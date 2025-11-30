import React, { useState, useRef, useCallback, useEffect } from 'react';
import { analyzeNarrativeForSounds, generateNarratorSpeech, generateCreativeStory } from './services/geminiService';
import { AudioCue, ActiveSound, SoundAsset, SoundCategory } from './types';
import { SOUND_LIBRARY } from './constants';
import AudioVisualizer from './components/AudioVisualizer';

// --- Advanced Diagnostic Helpers ---

interface DiagnosticResult {
  status: 'success' | 'error' | 'warning' | 'pending';
  message: string;
  details?: string;
  httpStatus?: number;
  mimeType?: string;
}

const diagnoseAudioUrl = async (url: string): Promise<DiagnosticResult> => {
  try {
    // 1. Network Connectivity & HTTP Status Check
    const response = await fetch(url, { method: 'HEAD', mode: 'cors' });
    
    if (!response.ok) {
      return {
        status: 'error',
        message: `HTTP Error ${response.status}`,
        details: response.statusText,
        httpStatus: response.status
      };
    }

    const mimeType = response.headers.get('content-type');
    
    // 2. Browser Compatibility Check
    const audio = new Audio();
    const canPlay = audio.canPlayType(mimeType || 'audio/ogg');
    
    if (canPlay === '') {
      return {
        status: 'warning',
        message: 'Format Likely Unsupported',
        details: `Browser cannot play ${mimeType}`,
        mimeType: mimeType || 'unknown'
      };
    }

    // 3. Actual Load Test
    return new Promise((resolve) => {
      const testAudio = new Audio(url);
      testAudio.volume = 0;
      testAudio.crossOrigin = "anonymous";
      
      const timeout = setTimeout(() => {
        testAudio.pause();
        resolve({
          status: 'warning',
          message: 'Timeout',
          details: 'Loading took too long (>3s)'
        });
      }, 3000);

      testAudio.oncanplaythrough = () => {
        clearTimeout(timeout);
        resolve({
          status: 'success',
          message: 'Operational',
          mimeType: mimeType || 'unknown',
          httpStatus: 200
        });
      };

      testAudio.addEventListener('error', (e) => {
        clearTimeout(timeout);
        const target = e.currentTarget as HTMLAudioElement;
        const errCode = target.error ? target.error.code : 0;
        let specificError = 'Unknown Media Error';
        
        // Detailed MediaError Mapping
        switch (errCode) {
          case 1: specificError = 'Aborted by User'; break;
          case 2: specificError = 'Network Error (Media Layer)'; break;
          case 3: specificError = 'Decoding Failed (Corrupt/Unsupported)'; break;
          case 4: specificError = 'Source Not Supported'; break;
        }

        resolve({
          status: 'error',
          message: specificError,
          details: `Code: ${errCode}`,
          mimeType: mimeType || 'unknown'
        });
      });
    });

  } catch (error: any) {
    return {
      status: 'error',
      message: 'Network Unreachable',
      details: error.message || 'CORS or Offline'
    };
  }
};

// --- Sound Check Modal Component ---
const SoundCheckModal: React.FC<{ onClose: () => void; customLibrary: SoundAsset[] }> = ({ onClose, customLibrary }) => {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isDiagnosticsRunning, setIsDiagnosticsRunning] = useState(false);
  const [diagnosticResults, setDiagnosticResults] = useState<Record<string, DiagnosticResult>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const FULL_LIBRARY = [...SOUND_LIBRARY, ...customLibrary];

  const handlePlay = (sound: SoundAsset) => {
    if (isDiagnosticsRunning) return;

    // Stop currently playing sound if any
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }

    // If clicking the same sound that is playing, just stop (toggle off)
    if (playingId === sound.id) {
      setPlayingId(null);
      return;
    }

    // Play new sound
    const audio = new Audio(sound.url);
    audio.crossOrigin = "anonymous";
    audio.volume = 1.0;
    audioRef.current = audio;
    
    audio.onended = () => setPlayingId(null);
    
    audio.addEventListener('error', (e) => {
      const target = e.currentTarget as HTMLAudioElement;
      const code = target.error?.code || 0;
      let msg = 'Unknown';
      if(code === 3) msg = "Decode Error";
      if(code === 4) msg = "Source Not Supported";
      
      console.error(`Error playing ${sound.name}:`, { 
        code, 
        message: target.error?.message,
        src: target.src 
      });
      setPlayingId(null);
      alert(`Failed to load: ${sound.name}\nReason: ${msg}\nURL: ${sound.url}`);
    });

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          setPlayingId(sound.id);
        })
        .catch(e => {
          console.error("Play error", e);
          setPlayingId(null);
        });
    }
  };

  const runDiagnostics = async () => {
    if (isDiagnosticsRunning) return;
    setIsDiagnosticsRunning(true);
    setDiagnosticResults({});
    
    // Stop manual playback
    if (audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
    }

    for (const sound of FULL_LIBRARY) {
      setPlayingId(sound.id); 
      setDiagnosticResults(prev => ({ 
        ...prev, 
        [sound.id]: { status: 'pending', message: 'Analyzing...' } 
      }));

      // Use the advanced diagnostic function
      const result = await diagnoseAudioUrl(sound.url);
      
      setDiagnosticResults(prev => ({ 
        ...prev, 
        [sound.id]: result 
      }));
      
      // Small pause to let UI breathe
      await new Promise(r => setTimeout(r, 100));
    }

    setPlayingId(null);
    setIsDiagnosticsRunning(false);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const results = Object.values(diagnosticResults) as DiagnosticResult[];
  const successCount = results.filter(s => s.status === 'success').length;
  const errorCount = results.filter(s => s.status === 'error').length;
  const warningCount = results.filter(s => s.status === 'warning').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="p-6 border-b border-slate-800 flex justify-between items-center bg-slate-900">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-indigo-400"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                  Deep Audio Diagnostics
              </h2>
              <p className="text-slate-400 text-sm mt-1">
                 {isDiagnosticsRunning 
                   ? `Analyzing Network & Codecs... (${Object.keys(diagnosticResults).length}/${FULL_LIBRARY.length})`
                   : `Validating ${FULL_LIBRARY.length} audio assets via HTTP HEAD & Media Decoding.`
                 }
              </p>
            </div>
            <div className="flex gap-3">
                <button 
                    onClick={runDiagnostics}
                    disabled={isDiagnosticsRunning}
                    className={`
                        px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-all
                        ${isDiagnosticsRunning 
                            ? 'bg-slate-800 text-slate-500 cursor-wait' 
                            : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-500/20'}
                    `}
                >
                    {isDiagnosticsRunning ? (
                        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" /></svg>
                    ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
                    )}
                    Run Full Scan
                </button>
                <button onClick={onClose} className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 p-2 rounded-full transition-colors">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                </button>
            </div>
        </div>

        {/* Sound Grid */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 bg-slate-950/50">
            {FULL_LIBRARY.map(sound => {
                const result = diagnosticResults[sound.id];
                const status = result?.status;
                
                return (
                <div key={sound.id} 
                     onClick={() => handlePlay(sound)}
                     className={`
                       relative p-4 rounded-xl border transition-all cursor-pointer group select-none overflow-hidden flex flex-col justify-between h-32
                       ${playingId === sound.id 
                         ? 'bg-indigo-900/20 border-indigo-500 ring-1 ring-indigo-500' 
                         : status === 'error' ? 'bg-red-950/20 border-red-900/50' 
                         : status === 'warning' ? 'bg-amber-950/20 border-amber-900/50'
                         : 'bg-slate-800/40 border-slate-700 hover:bg-slate-800'}
                     `}
                >
                    <div className="flex justify-between items-start">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded tracking-wide uppercase truncate max-w-[70%]
                          ${sound.category === 'AMBIENCE' ? 'bg-cyan-900/30 text-cyan-300 border border-cyan-800' : 
                            sound.category === 'FOLEY' ? 'bg-amber-900/30 text-amber-300 border border-amber-800' : 
                            sound.category === 'ALARMS' ? 'bg-red-900/30 text-red-300 border border-red-800' : 
                            sound.category === 'ANIMALS' ? 'bg-emerald-900/30 text-emerald-300 border border-emerald-800' :
                            sound.category === 'WEATHER' ? 'bg-sky-900/30 text-sky-300 border border-sky-800' :
                            sound.category === 'HORROR' ? 'bg-orange-900/30 text-orange-300 border border-orange-800' :
                            sound.category === 'CROWDS' ? 'bg-pink-900/30 text-pink-300 border border-pink-800' :
                            sound.category === 'HUMAN_VOICES' ? 'bg-violet-900/30 text-violet-300 border border-violet-800' :
                            sound.category === 'SCIENCE_FICTION' ? 'bg-fuchsia-900/30 text-fuchsia-300 border-fuchsia-800' :
                            sound.category === 'DOORS' ? 'bg-teal-900/30 text-teal-300 border-teal-800' :
                            'bg-purple-900/30 text-purple-300 border border-purple-800'}
                        `}>
                            {sound.category}
                        </span>
                        
                        {/* Status Icon */}
                        {status === 'success' && <div className="text-green-400"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></div>}
                        {status === 'error' && <div className="text-red-400"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></div>}
                        {status === 'warning' && <div className="text-amber-400"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>}
                        {status === 'pending' && <div className="text-indigo-400 animate-spin"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg></div>}
                    </div>

                    <div>
                        <div className={`font-medium truncate transition-colors ${playingId === sound.id ? 'text-white' : 'text-slate-300 group-hover:text-white'}`}>
                        {sound.name}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate opacity-60">
                        {sound.id}
                        </div>
                    </div>

                    {/* Diagnostic Detail Footer */}
                    {status && status !== 'pending' && (
                        <div className={`text-[10px] font-mono border-t pt-2 mt-1 truncate
                            ${status === 'error' ? 'border-red-800 text-red-300' : 
                              status === 'warning' ? 'border-amber-800 text-amber-300' :
                              'border-green-800 text-green-300'}
                        `}>
                            <span className="font-bold">{result.message}</span>
                            {result.httpStatus && <span className="ml-1 opacity-75">({result.httpStatus})</span>}
                            {result.details && <span className="block opacity-60 text-[9px] truncate">{result.details}</span>}
                        </div>
                    )}
                </div>
            )})}
        </div>
        
        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-900 text-center text-slate-500 text-xs flex justify-between items-center px-6">
            <span className="font-mono">Total Assets: {FULL_LIBRARY.length}</span>
            
            {(successCount > 0 || errorCount > 0) && (
                 <div className="flex gap-4">
                    <span className="text-green-400 font-bold">{successCount} OK</span>
                    <span className="text-amber-400 font-bold">{warningCount} Warn</span>
                    <span className="text-red-400 font-bold">{errorCount} Failed</span>
                 </div>
            )}
        </div>
      </div>
    </div>
  );
};


const App: React.FC = () => {
  const [inputText, setInputText] = useState('It was a stormy night in the city. The wind howled through the alleyways. Suddenly, heavy footsteps approached from behind. A door creaked open slowly, revealing a dark figure.');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [narratorPlaying, setNarratorPlaying] = useState(false);
  const [activeSounds, setActiveSounds] = useState<ActiveSound[]>([]);
  const [scheduledCues, setScheduledCues] = useState<AudioCue[]>([]);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [showSoundCheck, setShowSoundCheck] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [aiActiveCategories, setAiActiveCategories] = useState<SoundCategory[]>([]);
  const [filterByContext, setFilterByContext] = useState(false);

  // Custom Audio State
  const [customLibrary, setCustomLibrary] = useState<SoundAsset[]>([]);
  const [customUrl, setCustomUrl] = useState('');
  const [customName, setCustomName] = useState('');
  
  // Refs for audio management to avoid closure staleness during async timeouts
  const narratorAudioRef = useRef<HTMLAudioElement | null>(null);
  const soundPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const addLog = (msg: string) => {
    setLogs(prev => [`[${new Date().toLocaleTimeString().split(' ')[0]}] ${msg}`, ...prev].slice(50));
  };

  // Timer for Timeline visualization
  useEffect(() => {
    if (isPlaying) {
      const startTime = Date.now();
      timerIntervalRef.current = setInterval(() => {
        setElapsedTime((Date.now() - startTime) / 1000);
      }, 100);
    } else {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
      }
      setElapsedTime(0);
    }
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [isPlaying]);

  // Helper to safely modify active sounds state
  const addActiveSound = (instanceId: string, soundId: string, audio: HTMLAudioElement, volume: number) => {
    setActiveSounds(prev => [...prev, {
      id: instanceId,
      soundId,
      audioElement: audio,
      volume,
      isPlaying: true
    }]);
  };

  const removeActiveSound = (instanceId: string) => {
    setActiveSounds(prev => prev.filter(s => s.id !== instanceId));
  };

  // Custom Sound Handlers
  const handlePreviewSound = () => {
    if (!customUrl) return;
    const audio = new Audio(customUrl);
    audio.crossOrigin = "anonymous";
    audio.play()
      .then(() => addLog(`Previewing: ${customName || 'Custom Audio'}`))
      .catch((e) => addLog(`Preview Error: ${e.message}`));
  };

  const handleAddCustomSound = () => {
    if (!customUrl || !customName) {
      alert("Please provide both a URL and a name.");
      return;
    }
    const newSound: SoundAsset = {
      id: `custom_${Date.now()}`,
      name: customName,
      category: SoundCategory.MUSIC, // Default to music, could be a dropdown
      url: customUrl
    };
    setCustomLibrary(prev => [...prev, newSound]);
    setCustomUrl('');
    setCustomName('');
    addLog(`Added to Library: ${newSound.name}`);
  };

  const handleExportLibrary = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(customLibrary));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "my_sounds.json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  const handleImportLibrary = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (Array.isArray(json)) {
          setCustomLibrary(json);
          addLog(`Imported ${json.length} custom sounds.`);
        } else {
          alert("Invalid JSON format");
        }
      } catch (err) {
        alert("Error parsing JSON");
      }
    };
    reader.readAsText(file);
  };

  // Cleanup function to stop all audio
  const stopAllAudio = useCallback(() => {
    // Stop narrator
    if (narratorAudioRef.current) {
      narratorAudioRef.current.pause();
      narratorAudioRef.current.currentTime = 0;
      narratorAudioRef.current = null;
    }
    setNarratorPlaying(false);

    // Stop all SFX
    soundPoolRef.current.forEach((audio) => {
      audio.pause();
      audio.currentTime = 0;
    });
    soundPoolRef.current.clear();
    setActiveSounds([]);

    // Clear timeouts
    timeoutsRef.current.forEach(clearTimeout);
    timeoutsRef.current = [];
    
    setIsPlaying(false);
    addLog("Broadcast ended.");
  }, []);

  const playSoundCue = (cue: AudioCue) => {
    const allSounds = [...SOUND_LIBRARY, ...customLibrary];
    const soundAsset = allSounds.find(s => s.id === cue.soundId);
    if (!soundAsset) {
      addLog(`Error: Sound ID ${cue.soundId} not found.`);
      return;
    }

    // Handle STOP or FADE_OUT
    if (cue.action === 'STOP' || cue.action === 'FADE_OUT') {
      let found = false;
      // Convert map entries to array to iterate safely while modifying
      Array.from(soundPoolRef.current.entries()).forEach(([key, audio]) => {
        // Check if the key starts with the soundId (simple matching strategy)
        if (key.startsWith(cue.soundId)) {
          found = true;
          if (cue.action === 'FADE_OUT') {
            addLog(`Fading out: ${soundAsset.name}`);
            const fadeInterval = setInterval(() => {
              if (audio.volume > 0.05) {
                audio.volume -= 0.05;
              } else {
                audio.pause();
                clearInterval(fadeInterval);
                soundPoolRef.current.delete(key);
                removeActiveSound(key);
              }
            }, 100);
          } else {
            // Hard stop
            addLog(`Stopping: ${soundAsset.name}`);
            audio.pause();
            soundPoolRef.current.delete(key);
            removeActiveSound(key);
          }
        }
      });
      if (!found) addLog(`Info: Tried to stop ${soundAsset.name} but active instance not found.`);
      return;
    }

    // Handle START or FADE_IN
    const audio = new Audio(soundAsset.url);
    audio.crossOrigin = "anonymous"; 
    
    const instanceId = `${cue.soundId}_${Date.now()}_${Math.random()}`;
    const targetVolume = Math.max(0, Math.min(1, cue.volume));
    
    audio.loop = cue.loop;
    
    // Initial volume
    if (cue.action === 'FADE_IN') {
      audio.volume = 0;
    } else {
      audio.volume = targetVolume;
    }
    
    // Cleanup on end
    audio.onended = () => {
      if (!cue.loop) {
        soundPoolRef.current.delete(instanceId);
        removeActiveSound(instanceId);
        addLog(`Finished: ${soundAsset.name}`);
      }
    };

    audio.addEventListener('error', (e) => {
      const target = e.currentTarget as HTMLAudioElement;
      const errorCode = target.error ? target.error.code : 0;
      let errorType = 'Unknown';
      let errorSuggestion = '';

      switch (errorCode) {
        case 1: 
          errorType = 'Aborted'; 
          break;
        case 2: 
          errorType = 'Network'; 
          errorSuggestion = 'Check internet or firewall';
          break;
        case 3: 
          errorType = 'Decode Failed'; 
          errorSuggestion = 'Browser codec issue';
          break;
        case 4: 
          errorType = 'Src Not Supported'; 
          errorSuggestion = '404 or Bad Format';
          break;
      }
      
      console.error(`Audio Error [${errorType}]: ${soundAsset.url}`);
      addLog(`ERR: ${soundAsset.name} failed (${errorType}). ${errorSuggestion}`);
      removeActiveSound(instanceId);
    });

    // Add to pool and state
    soundPoolRef.current.set(instanceId, audio);
    addActiveSound(instanceId, cue.soundId, audio, audio.volume);
    
    // Play
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          addLog(`${cue.action === 'FADE_IN' ? 'Fading in' : 'Playing'}: ${soundAsset.name}`);
          
          // Handle Fade In execution
          if (cue.action === 'FADE_IN') {
            const fadeInterval = setInterval(() => {
              if (audio.volume < targetVolume - 0.05) {
                audio.volume += 0.05;
                // Update state for visualizer
                setActiveSounds(prev => prev.map(s => s.id === instanceId ? { ...s, volume: audio.volume } : s));
              } else {
                audio.volume = targetVolume;
                clearInterval(fadeInterval);
              }
            }, 100);
          }
        })
        .catch(error => {
          console.warn(`Autoplay prevented or playback error for ${soundAsset.name}`, error);
          // Don't log as error to UI immediately if it's just a race condition
          soundPoolRef.current.delete(instanceId);
          removeActiveSound(instanceId);
        });
    }
  };

  const handleGenerateStory = async () => {
    if (isPlaying) return;
    setIsProcessing(true);
    setInputText("Generando historia creativa...");
    try {
      const story = await generateCreativeStory(customLibrary);
      setInputText(story);
    } catch (e) {
      addLog("Failed to generate story.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateAndPlay = async () => {
    if (!inputText.trim()) return;
    
    stopAllAudio(); // Clear previous session
    setScheduledCues([]); // Clear cues
    setIsProcessing(true);
    setAiActiveCategories([]); // Clear index
    addLog("Analyzing narrative and generating voice...");

    try {
      // Parallel execution for speed
      // Now expecting { cues, relevantCategories } from analyzeNarrativeForSounds
      const [analysisResult, narratorAudioUrl] = await Promise.all([
        analyzeNarrativeForSounds(inputText, customLibrary),
        generateNarratorSpeech(inputText)
      ]);
      
      const cues = analysisResult.cues;
      const relevantCategories = analysisResult.relevantCategories;

      addLog(`Analysis complete. Generated ${cues.length} cues. Index size: ${relevantCategories.length} categories.`);
      setAiActiveCategories(relevantCategories);
      
      // Sort cues by delay for the timeline
      const sortedCues = cues.sort((a, b) => a.delay - b.delay);
      setScheduledCues(sortedCues);

      if (!narratorAudioUrl) {
        addLog("Error: Could not generate narrator audio.");
        setIsProcessing(false);
        return;
      }

      setIsPlaying(true);
      setIsProcessing(false);

      // 1. Prepare Narrator
      const narratorAudio = new Audio(narratorAudioUrl);
      narratorAudio.crossOrigin = "anonymous";
      narratorAudioRef.current = narratorAudio;
      narratorAudio.volume = 1.0;
      
      narratorAudio.onplay = () => {
        setNarratorPlaying(true);
        addLog("Narrator started speaking.");
      };
      
      narratorAudio.onended = () => {
        setNarratorPlaying(false);
        addLog("Narrator finished.");
        // Stop ambience 5 seconds after narrator finishes to close the scene
        const timeout = setTimeout(() => {
             // Only stop if user hasn't already stopped it manually
             stopAllAudio(); 
        }, 5000); 
        timeoutsRef.current.push(timeout);
      };

      narratorAudio.addEventListener('error', (e) => {
         const target = e.currentTarget as HTMLAudioElement;
         console.error("Narrator Playback Error:", target.error);
         addLog("Error: Narrator audio source rejected.");
      });

      // 2. Schedule Sound Cues
      cues.forEach((cue) => {
        const delayMs = cue.delay * 1000;
        const timeoutId = setTimeout(() => {
          playSoundCue(cue);
        }, delayMs);
        timeoutsRef.current.push(timeoutId);
      });

      // 3. Start Narrator (starts the timeline)
      // Small delay to ensure React state has settled if needed, but not strictly necessary
      setTimeout(() => {
        narratorAudio.play().catch(e => {
            console.error("Narrator play failed", e);
            addLog("Error: Could not play narrator audio. Check browser permissions.");
        });
      }, 100);

    } catch (error: any) {
      console.error("Generation Error", error);
      
      let msg = "Critical error during generation.";
      if (error.message?.toLowerCase().includes('quota') || error.message?.includes('429')) {
         msg = "API Quota Exceeded. Please check your plan or wait a minute before retrying.";
      }
      
      addLog(msg);
      setIsProcessing(false);
    }
  };

  const getSoundName = (id: string) => {
    const all = [...SOUND_LIBRARY, ...customLibrary];
    return all.find(s => s.id === id)?.name || id;
  };

  // Logic for filtered view
  const categories = [
    { label: 'All', value: 'ALL', color: 'slate' },
    { label: 'Ambience', value: SoundCategory.AMBIENCE, color: 'cyan' },
    { label: 'Foley', value: SoundCategory.FOLEY, color: 'amber' },
    { label: 'Music', value: SoundCategory.MUSIC, color: 'purple' },
    { label: 'Alarms', value: SoundCategory.ALARMS, color: 'red' },
    { label: 'Animals', value: SoundCategory.ANIMALS, color: 'emerald' },
    { label: 'Weather', value: SoundCategory.WEATHER, color: 'sky' },
    { label: 'Horror', value: SoundCategory.HORROR, color: 'orange' },
    { label: 'Crowds', value: SoundCategory.CROWDS, color: 'pink' },
    { label: 'Voices', value: SoundCategory.HUMAN_VOICES, color: 'violet' },
    { label: 'Sci-Fi', value: SoundCategory.SCIENCE_FICTION, color: 'fuchsia' },
    { label: 'Doors', value: SoundCategory.DOORS, color: 'teal' },
  ];

  // Helper to get color for category
  const getCatColor = (cat: string) => categories.find(c => c.value === cat)?.color || 'slate';

  const filteredSounds = [...SOUND_LIBRARY, ...customLibrary].filter(s => {
    // Primary Filter: Category Tabs
    const catMatch = selectedCategory === 'ALL' || s.category === selectedCategory;
    
    // Secondary Filter: AI Context Only
    const contextMatch = !filterByContext || (aiActiveCategories.length === 0 ? true : aiActiveCategories.includes(s.category));
    
    return catMatch && contextMatch;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col p-4 md:p-8 max-w-7xl mx-auto">
      {/* Sound Check Modal */}
      {showSoundCheck && <SoundCheckModal onClose={() => setShowSoundCheck(false)} customLibrary={customLibrary} />}

      {/* Header */}
      <header className="mb-8 flex justify-between items-center border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-indigo-400 to-amber-400 bg-clip-text text-transparent">
            RadioFoley AI
          </h1>
          <p className="text-slate-400 text-sm mt-1">Real-time Generative Radio Novela Engine</p>
        </div>
        <div className="flex items-center gap-4">
          <button 
            onClick={() => setShowSoundCheck(true)}
            className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-full transition-colors border border-slate-700 flex items-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
            System Diagnostics
          </button>
          
          <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 rounded-full border border-slate-800">
            <div className={`h-2.5 w-2.5 rounded-full ${isPlaying ? 'bg-green-500 animate-pulse' : 'bg-slate-700'}`}></div>
            <span className="text-xs font-mono text-slate-500">{isPlaying ? 'ON AIR' : 'OFF AIR'}</span>
          </div>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Controls & Input */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-slate-900/50 p-4 rounded-xl border border-slate-800 relative group">
             <label className="block text-sm font-medium text-slate-400 mb-2 flex justify-between items-center">
                Narrative Script
                <button 
                  onClick={handleGenerateStory}
                  disabled={isProcessing || isPlaying}
                  className="text-xs bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 px-2 py-1 rounded transition-colors flex items-center gap-1 border border-indigo-500/30"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/></svg>
                  Auto-Generate
                </button>
             </label>
            <textarea
              className="w-full h-64 bg-slate-900 border border-slate-700 rounded-lg p-4 text-slate-200 focus:ring-2 focus:ring-indigo-500 focus:outline-none resize-none font-serif leading-relaxed"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Enter your story here..."
              disabled={isPlaying || isProcessing}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <button
              onClick={handleGenerateAndPlay}
              disabled={isPlaying || isProcessing || !inputText}
              className={`flex items-center justify-center gap-2 p-4 rounded-lg font-bold transition-all shadow-lg
                ${isPlaying || isProcessing 
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed' 
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-500/20'}`}
            >
              {isProcessing ? (
                <>
                  <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  <span>Broadcast</span>
                </>
              )}
            </button>

            <button
              onClick={stopAllAudio}
              disabled={!isPlaying}
              className={`flex items-center justify-center gap-2 p-4 rounded-lg font-bold transition-all border
                ${!isPlaying 
                  ? 'border-slate-800 text-slate-600 cursor-not-allowed' 
                  : 'border-red-900/50 bg-red-950/30 text-red-400 hover:bg-red-900/50 hover:text-white'}`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
              <span>Stop</span>
            </button>
          </div>

           {/* AI Context Analysis View */}
          {aiActiveCategories.length > 0 && (
            <div className="bg-gradient-to-r from-indigo-900/20 to-slate-900/20 rounded-lg p-3 border border-indigo-500/30 animate-in fade-in slide-in-from-top-2">
                <div className="flex justify-between items-center mb-2">
                    <h3 className="text-xs font-bold text-indigo-300 uppercase tracking-widest flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
                        AI Active Index
                    </h3>
                    <span className="text-[10px] text-indigo-400/60 font-mono">Contextual Filter</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                    {aiActiveCategories.map(cat => {
                         const color = getCatColor(cat);
                         return (
                            <span key={cat} className={`text-[10px] px-2 py-0.5 rounded border bg-${color}-900/30 text-${color}-300 border-${color}-800`}>
                                {cat}
                            </span>
                         )
                    })}
                </div>
            </div>
          )}

          <div className="bg-slate-900/30 rounded-lg p-4 border border-slate-800">
             <div className="flex justify-between items-center mb-3">
               <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Sound Library</h3>
               
               {/* Context Filter Toggle */}
               <button 
                onClick={() => setFilterByContext(!filterByContext)}
                disabled={aiActiveCategories.length === 0}
                className={`
                    text-[10px] px-2 py-1 rounded border transition-colors flex items-center gap-1
                    ${filterByContext 
                        ? 'bg-indigo-600 border-indigo-500 text-white' 
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}
                    ${aiActiveCategories.length === 0 ? 'opacity-50 cursor-not-allowed' : ''}
                `}
               >
                   <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                   {filterByContext ? 'AI Context Only' : 'Show All'}
               </button>
             </div>
             
             {/* Filters */}
             <div className="flex gap-2 mb-3 overflow-x-auto pb-2 scrollbar-none">
                {categories.map(cat => (
                  <button
                    key={cat.value}
                    onClick={() => setSelectedCategory(cat.value)}
                    className={`
                      text-[10px] font-bold px-3 py-1 rounded-full whitespace-nowrap transition-all border
                      ${selectedCategory === cat.value 
                        ? `bg-${cat.color}-500 text-white border-${cat.color}-400 shadow-md shadow-${cat.color}-500/20` 
                        : `bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700 hover:text-slate-200`}
                    `}
                  >
                    {cat.label}
                  </button>
                ))}
             </div>

             {/* Filtered List with Max Height */}
             <div className="flex flex-wrap gap-2 mb-4 h-40 overflow-y-auto content-start pr-2 scrollbar-thin">
                {filteredSounds.length === 0 && <span className="text-xs text-slate-600 p-2">No sounds found matching current filters.</span>}
                {filteredSounds.map(sound => {
                    const color = getCatColor(sound.category);
                    const colorClass = `bg-${color}-900/30 text-${color}-300 border-${color}-800`;
                    
                    // Is this sound part of the active context index?
                    const isIndexed = aiActiveCategories.includes(sound.category);

                    return (
                    <span key={sound.id} className={`text-[10px] px-2 py-1 rounded border flex items-center gap-1 ${colorClass} ${isIndexed ? 'ring-1 ring-white/20' : 'opacity-80'}`}>
                        {/* Dot indicator for indexed items */}
                        {isIndexed && <span className="w-1.5 h-1.5 bg-white rounded-full mr-0.5 animate-pulse"></span>}
                        {sound.id.startsWith('custom') && <span className="w-1.5 h-1.5 bg-current rounded-full opacity-50"></span>}
                        {sound.name}
                    </span>
                    );
                })}
             </div>

             {/* Custom Audio Manager */}
             <div className="border-t border-slate-800 pt-3">
                 <h4 className="text-xs font-bold text-slate-400 mb-2">Custom Audio Manager</h4>
                 <div className="grid gap-2">
                    <input 
                      type="text" 
                      placeholder="Audio URL (mp3/ogg/wav)..." 
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white focus:border-indigo-500 outline-none"
                      value={customUrl}
                      onChange={e => setCustomUrl(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="Name (e.g. Explosion)" 
                        className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white focus:border-indigo-500 outline-none"
                        value={customName}
                        onChange={e => setCustomName(e.target.value)}
                      />
                      <button onClick={handlePreviewSound} className="bg-slate-700 hover:bg-slate-600 text-white px-3 rounded text-xs">
                        Preview
                      </button>
                      <button onClick={handleAddCustomSound} className="bg-indigo-700 hover:bg-indigo-600 text-white px-3 rounded text-xs">
                        Add
                      </button>
                    </div>
                    <div className="flex justify-between mt-2">
                        <label className="cursor-pointer text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1 rounded flex items-center gap-1">
                           <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                           Load JSON
                           <input type="file" className="hidden" accept=".json" onChange={handleImportLibrary} />
                        </label>
                        <button onClick={handleExportLibrary} disabled={customLibrary.length === 0} className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1 rounded disabled:opacity-50 flex items-center gap-1">
                           <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                           Save JSON
                        </button>
                    </div>
                 </div>
             </div>
          </div>
        </div>

        {/* Right Column: Visualizer & Logs */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <AudioVisualizer 
            activeSounds={activeSounds} 
            isPlaying={isPlaying} 
            narratorPlaying={narratorPlaying} 
          />
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-[500px]">
            {/* Timeline View */}
            <div className="bg-slate-900/50 rounded-xl border border-slate-800 p-4 font-mono text-xs overflow-hidden flex flex-col h-full">
              <h3 className="text-slate-500 font-bold mb-2 border-b border-slate-800 pb-2 flex justify-between">
                <span>Cue Timeline</span>
                <span className="text-indigo-400">{elapsedTime.toFixed(1)}s</span>
              </h3>
              <div className="flex-1 overflow-y-auto space-y-2 pr-2 scrollbar-thin">
                {scheduledCues.length === 0 && !isPlaying && <span className="text-slate-600 italic">No scheduled cues.</span>}
                {scheduledCues.map((cue, idx) => {
                  const isPast = elapsedTime > cue.delay;
                  const isUpcoming = !isPast && (cue.delay - elapsedTime) < 2; // Coming up in 2s
                  const isActive = isPast && (cue.delay - elapsedTime) > -1; // Just happened
                  
                  return (
                    <div 
                      key={idx} 
                      className={`flex justify-between items-center p-2 rounded border-l-2 transition-all
                        ${isActive ? 'bg-indigo-900/30 border-indigo-400 text-indigo-200' : 
                          isPast ? 'bg-slate-800/20 border-slate-700 text-slate-500' : 
                          'bg-slate-800/50 border-slate-600 text-slate-300'}
                      `}
                    >
                      <div className="flex flex-col">
                        <span className="font-semibold">{getSoundName(cue.soundId)}</span>
                        <span className="text-[10px] uppercase opacity-75">{cue.action}</span>
                      </div>
                      <div className="flex items-center gap-2">
                         {isActive && <div className="h-2 w-2 rounded-full bg-indigo-500 animate-pulse"></div>}
                         <span className="font-mono">{cue.delay}s</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Logs View */}
            <div className="bg-black/40 rounded-xl border border-slate-800 p-4 font-mono text-xs overflow-hidden flex flex-col h-full">
              <h3 className="text-slate-500 font-bold mb-2 border-b border-slate-800 pb-2">Production Logs</h3>
              <div className="flex-1 overflow-y-auto space-y-1 pr-2 scrollbar-thin">
                {logs.length === 0 && <span className="text-slate-600 italic">Ready for input...</span>}
                {logs.map((log, idx) => (
                  <div key={idx} className="text-slate-300 border-l-2 border-slate-700 pl-2 py-0.5 animate-in fade-in slide-in-from-left-2">
                    {log}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

      </main>
    </div>
  );
};

export default App;