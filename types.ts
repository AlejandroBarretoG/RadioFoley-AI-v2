
export enum SoundCategory {
  AMBIENCE = 'AMBIENCE',
  FOLEY = 'FOLEY',
  MUSIC = 'MUSIC',
  ALARMS = 'ALARMS',
  ANIMALS = 'ANIMALS',
  WEATHER = 'WEATHER',
  HORROR = 'HORROR',
  CROWDS = 'CROWDS',
  HUMAN_VOICES = 'HUMAN_VOICES',
  SCIENCE_FICTION = 'SCIENCE_FICTION',
  DOORS = 'DOORS',
}

export interface SoundAsset {
  id: string;
  name: string;
  category: SoundCategory;
  url: string; // URL to the audio file
}

export interface AudioCue {
  soundId: string;
  action: 'START' | 'STOP' | 'FADE_IN' | 'FADE_OUT';
  volume: number; // 0.0 to 1.0
  duration?: number; // In seconds, if applicable
  delay: number; // Delay in seconds from the start of the segment
  loop: boolean;
}

export interface NarrativeSegment {
  text: string;
  cues: AudioCue[];
  narratorAudio?: string; // Base64 or Blob URL of the generated speech
}

export interface ActiveSound {
  id: string; // instance id
  soundId: string; // library id
  audioElement: HTMLAudioElement;
  volume: number;
  isPlaying: boolean;
}