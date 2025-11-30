import { GoogleGenAI, Type, Modality } from "@google/genai";
import { SOUND_LIBRARY, GOOGLE_GENAI_MODEL_LOGIC, GOOGLE_GENAI_MODEL_TTS } from '../constants';
import { AudioCue, SoundAsset, SoundCategory } from '../types';

const getAiClient = () => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API Key not found");
  }
  return new GoogleGenAI({ apiKey });
};

// --- Helper Functions for Retry Logic ---

const delayPromise = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Retries an async operation with exponential backoff.
 * Useful for handling 429 (Quota) or 503 (Server Overload) errors.
 */
async function retryWithBackoff<T>(fn: () => Promise<T>, retries = 3, baseDelay = 2000): Promise<T> {
  let attempt = 0;
  while (attempt < retries) {
    try {
      return await fn();
    } catch (error: any) {
      // Check for Quota (429) or Server Errors (5xx) or specific error messages
      const isQuota = error.status === 429 || error.message?.toLowerCase().includes('quota') || error.message?.includes('429');
      const isServer = error.status >= 500;
      
      // If it's a client error (e.g., Invalid Argument 400), throw immediately, don't retry.
      if (!isQuota && !isServer) throw error; 
      
      attempt++;
      if (attempt >= retries) throw error;
      
      // Calculate delay with jitter to prevent thundering herd
      const delay = baseDelay * Math.pow(2, attempt - 1) + (Math.random() * 1000); 
      console.warn(`API Error (${error.message}). Retrying in ${Math.round(delay)}ms... (Attempt ${attempt}/${retries})`);
      await delayPromise(delay);
    }
  }
  throw new Error("Max retries exceeded");
}

// --- Helper Functions for Audio Conversion ---

const base64ToUint8Array = (base64: string): Uint8Array => {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

const createWavUrl = (pcmData: Uint8Array): string => {
  // Config for Gemini 2.5 Flash TTS: 24kHz, 16-bit, Mono
  const numChannels = 1;
  const sampleRate = 24000;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmData.length;
  
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  
  // RIFF Chunk
  view.setUint8(0, 'R'.charCodeAt(0));
  view.setUint8(1, 'I'.charCodeAt(0));
  view.setUint8(2, 'F'.charCodeAt(0));
  view.setUint8(3, 'F'.charCodeAt(0));
  view.setUint32(4, 36 + dataSize, true); // ChunkSize
  view.setUint8(8, 'W'.charCodeAt(0));
  view.setUint8(9, 'A'.charCodeAt(0));
  view.setUint8(10, 'V'.charCodeAt(0));
  view.setUint8(11, 'E'.charCodeAt(0));
  
  // fmt Subchunk
  view.setUint8(12, 'f'.charCodeAt(0));
  view.setUint8(13, 'm'.charCodeAt(0));
  view.setUint8(14, 't'.charCodeAt(0));
  view.setUint8(15, ' '.charCodeAt(0));
  view.setUint32(16, 16, true); // Subchunk1Size
  view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true); // NumChannels
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, byteRate, true); // ByteRate
  view.setUint16(32, blockAlign, true); // BlockAlign
  view.setUint16(34, bitsPerSample, true); // BitsPerSample
  
  // data Subchunk
  view.setUint8(36, 'd'.charCodeAt(0));
  view.setUint8(37, 'a'.charCodeAt(0));
  view.setUint8(38, 't'.charCodeAt(0));
  view.setUint8(39, 'a'.charCodeAt(0));
  view.setUint32(40, dataSize, true); // Subchunk2Size
  
  // Write PCM data
  const payload = new Uint8Array(buffer, 44);
  payload.set(pcmData);
  
  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
};

// --- Service Functions ---

/**
 * Step 1: Intelligent "Index" Filter
 * Analyzes the text to determine which Sound Categories are actually relevant.
 * This drastically reduces the context size for the main prompt and improves selection accuracy.
 */
const identifyRelevantCategories = async (text: string): Promise<SoundCategory[]> => {
  const ai = getAiClient();
  const allCategories = Object.values(SoundCategory);
  
  // These categories are "Core" and should always be available as fallbacks or for general FX
  const coreCategories = [SoundCategory.FOLEY, SoundCategory.MUSIC, SoundCategory.AMBIENCE];

  const prompt = `
    You are an AI Sound Library Indexer. 
    Analyze the following narrative text and identify which specific Sound Categories would be required to sound design it.
    
    Narrative: "${text}"
    
    Available Categories:
    ${allCategories.join(', ')}
    
    Return a JSON array of the categories present or implied in the text.
    Example: ["WEATHER", "DOORS", "HORROR"]
  `;

  try {
    // Retry this lightweight call aggressively
    const response = await retryWithBackoff(() => ai.models.generateContent({
      model: GOOGLE_GENAI_MODEL_LOGIC,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
        }
      }
    }));

    const detected = JSON.parse(response.text || "[]") as SoundCategory[];
    // Merge detected categories with core categories, ensuring uniqueness
    return [...new Set([...detected, ...coreCategories])];
  } catch (error) {
    console.warn("Category identification failed (or quota hit), falling back to full library.", error);
    return allCategories;
  }
};


// 2. Logic Service: Determines what sounds to play based on text
export const analyzeNarrativeForSounds = async (narrativeText: string, customLibrary: SoundAsset[] = []): Promise<{ cues: AudioCue[], relevantCategories: SoundCategory[] }> => {
  const ai = getAiClient();
  const fullLibrary = [...SOUND_LIBRARY, ...customLibrary];

  // --- Step 1: Filter Options (Reduced List) ---
  const relevantCategories = await identifyRelevantCategories(narrativeText);
  
  const filteredLibrary = fullLibrary.filter(sound => relevantCategories.includes(sound.category));

  // Organize by category for the prompt "Index"
  const libraryByCat = filteredLibrary.reduce((acc, sound) => {
    if (!acc[sound.category]) acc[sound.category] = [];
    acc[sound.category].push(`${sound.id} ("${sound.name}")`);
    return acc;
  }, {} as Record<string, string[]>);

  let structuredLibraryString = "";
  for (const [cat, sounds] of Object.entries(libraryByCat)) {
    structuredLibraryString += `\nCATEGORY [${cat}]:\n  - ${sounds.join('\n  - ')}`;
  }

  // --- Step 2: Make Decisions on Reduced List ---
  const prompt = `
    You are a professional Radio Foley Artist and Audio Engineer AI.
    Your task is to analyze the provided narrative text and design a soundscape using ONLY the provided filtered sound library.
    
    SOUND LIBRARY INDEX (Filtered for this Context):
    ${structuredLibraryString}
    
    Narrative:
    "${narrativeText}"
    
    Instructions:
    1. Identify key moments in the text that require sound effects or ambience.
    2. Select the most appropriate 'soundId' from the library index above.
    3. Determine the 'volume' (0.1 to 1.0).
    4. Determine if it should 'loop' (true for ambience/music, false for quick foley/events).
    5. Determine the 'delay' in seconds relative to the start of the reading (estimate reading speed is 3 words per second).
    6. Return a JSON array of AudioCue objects.
    
    Rules:
    - Do not invent sound IDs. Use only the IDs provided in the index.
    - If a specific sound isn't available, pick the closest match from the available categories.
    - Layering is encouraged (e.g., Rain + Thunder + Wind).
  `;

  try {
    const response = await retryWithBackoff(() => ai.models.generateContent({
      model: GOOGLE_GENAI_MODEL_LOGIC,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              soundId: { type: Type.STRING },
              action: { type: Type.STRING, enum: ["START", "STOP", "FADE_IN", "FADE_OUT"] },
              volume: { type: Type.NUMBER },
              delay: { type: Type.NUMBER },
              loop: { type: Type.BOOLEAN },
              duration: { type: Type.NUMBER }
            },
            required: ["soundId", "action", "volume", "delay", "loop"]
          }
        }
      }
    }), 3, 2000); // 3 retries, start with 2s delay

    let jsonText = response.text || "[]";
    // Strip markdown if present
    jsonText = jsonText.replace(/```json/g, '').replace(/```/g, '').trim();
    
    return {
      cues: JSON.parse(jsonText) as AudioCue[],
      relevantCategories
    };
  } catch (error) {
    console.error("Gemini Analysis Error:", error);
    // Return empty results rather than crashing the app
    return { cues: [], relevantCategories: relevantCategories || [] };
  }
};

// 2. TTS Service: Generates the narrator's voice
export const generateNarratorSpeech = async (text: string): Promise<string | null> => {
  const ai = getAiClient();
  
  try {
    const response = await retryWithBackoff(() => ai.models.generateContent({
      model: GOOGLE_GENAI_MODEL_TTS,
      contents: {
        parts: [{ text: text }]
      },
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Puck' } // Deep, storytelling voice
          }
        }
      }
    }), 3, 2000);

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      // The API returns raw PCM 24kHz. Convert to WAV for browser playback.
      const pcmData = base64ToUint8Array(base64Audio);
      return createWavUrl(pcmData);
    }
    return null;
  } catch (error) {
    console.error("Gemini TTS Error:", error);
    return null;
  }
};

// 3. Creative Service: Generates a story based on available sounds
export const generateCreativeStory = async (customLibrary: SoundAsset[] = []): Promise<string> => {
  const ai = getAiClient();
  // We use categories instead of individual file names to avoid token overflow and encourage broader creativity
  const categories = Object.values(SoundCategory).join(', ');
  
  const prompt = `
    Write a short, engaging, and atmospheric narrative script (approx 4-5 sentences) for a "Radio Novela".
    
    Constraint: The story MUST be written in such a way that it can be enhanced by sound effects from the following categories: 
    [${categories}].
    
    Choose a genre: Horror, Noir, Sci-Fi, or Drama.
    Do not include stage directions like [sound], just write the text to be spoken by the narrator.
    Make it descriptive so the audio engine can pick up on keywords (e.g. "The door creaked open", "The thunder crashed").
  `;

  try {
    const response = await retryWithBackoff(() => ai.models.generateContent({
      model: GOOGLE_GENAI_MODEL_LOGIC,
      contents: prompt,
    }));
    return response.text || "";
  } catch (error) {
    console.error("Story Generation Error:", error);
    return "The system is momentarily overloaded. Please try generating a story again in a few seconds.";
  }
};