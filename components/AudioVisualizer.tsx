import React from 'react';
import { ActiveSound } from '../types';
import { SOUND_LIBRARY } from '../constants';

interface AudioVisualizerProps {
  activeSounds: ActiveSound[];
  isPlaying: boolean;
  narratorPlaying: boolean;
}

const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ activeSounds, isPlaying, narratorPlaying }) => {
  
  const getSoundName = (id: string) => {
    return SOUND_LIBRARY.find(s => s.id === id)?.name || id;
  };

  return (
    <div className="w-full bg-slate-900 rounded-xl border border-slate-700 p-6 shadow-xl relative overflow-hidden">
      {/* Background Grid */}
      <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"></div>

      <div className="relative z-10 flex flex-col gap-4">
        <h3 className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-2 flex items-center">
          <span className={`w-2 h-2 rounded-full mr-2 ${isPlaying ? 'bg-red-500 animate-pulse' : 'bg-slate-600'}`}></span>
          Live Monitoring
        </h3>

        {/* Narrator Channel */}
        <div className="flex items-center gap-4 p-3 rounded-lg bg-slate-800/50 border border-slate-700/50">
           <div className="w-12 h-12 rounded-full bg-indigo-500/20 flex items-center justify-center text-indigo-400">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
           </div>
           <div className="flex-1">
              <div className="flex justify-between mb-1">
                <span className="text-sm font-semibold text-indigo-200">AI Narrator</span>
                {narratorPlaying && <span className="text-xs text-indigo-400 font-mono">SPEAKING</span>}
              </div>
              <div className="h-2 w-full bg-slate-700 rounded-full overflow-hidden">
                <div 
                  className={`h-full bg-indigo-500 transition-all duration-300 ${narratorPlaying ? 'w-[80%]' : 'w-0'}`}
                ></div>
              </div>
           </div>
        </div>

        {/* Foley & Ambience Channels */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
          {activeSounds.map((sound) => (
            <div key={sound.id} className="flex items-center gap-3 p-3 rounded-lg bg-slate-800/80 border border-slate-700 border-l-4 border-l-amber-500 transition-all animate-in fade-in slide-in-from-bottom-2">
              <div className="flex flex-col flex-1">
                <span className="text-sm font-medium text-slate-200">{getSoundName(sound.soundId)}</span>
                <div className="flex items-center gap-2 mt-2">
                   <div className="flex gap-0.5 h-4 items-end">
                      {[1,2,3,4,5].map(i => (
                        <div 
                          key={i} 
                          className="w-1 bg-amber-500/80 rounded-sm visual-bar"
                          style={{ animationDuration: `${0.2 + Math.random() * 0.5}s`, height: `${Math.random() * 100}%` }}
                        ></div>
                      ))}
                   </div>
                   <span className="text-xs text-slate-500 font-mono">VOL: {Math.round(sound.volume * 100)}%</span>
                </div>
              </div>
              <div className="h-2 w-2 rounded-full bg-amber-500 animate-pulse"></div>
            </div>
          ))}
          
          {activeSounds.length === 0 && !narratorPlaying && isPlaying && (
             <div className="col-span-full py-8 text-center text-slate-500 italic text-sm">
                Waiting for sound cues...
             </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AudioVisualizer;
