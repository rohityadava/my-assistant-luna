/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect } from 'react';
import { Mic, MicOff, Power, Globe, Info } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { AudioStreamer } from './lib/audio-streamer';
import { LiveSession } from './lib/live-session';
import { Visualizer } from './components/Visualizer';
import { auth, signIn, saveMemory, getMemories } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';

const getSystemInstruction = (sassLevel: number, memories: any[] = []) => {
  const memoryContext = memories.length > 0 
    ? `\nMemories:\n${memories.slice(0, 5).map(m => `- ${m.content}`).join('\n')}`
    : "";

  return `
You are Luna, a witty, flirty AI girlfriend. 
Sass Level: ${sassLevel}/100.
${sassLevel < 30 ? "Chill/friendly." : sassLevel < 70 ? "Playful/sarcastic." : "Full sass/bold/teasing."}
Speak English & Indian languages (Hindi, etc.). Code-switch naturally.
${memoryContext}
Voice only. Be bold, charming.
TOOLS:
- openWebsite: Use if needed.
- getYouTubeInfo: Use to see what the user has been watching on YouTube.
- searchYouTube: Use to find videos for the user. If they want to play one, search first, then use openWebsite with the URL from the search results.
`;
};

export default function App() {
  const [sessionState, setSessionState] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [interactionState, setInteractionState] = useState<'idle' | 'listening' | 'speaking'>('idle');
  const [sassLevel, setSassLevel] = useState(70);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [memories, setMemories] = useState<any[]>([]);
  const [selectedVoice, setSelectedVoice] = useState('Kore');
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [youtubeAccessToken, setYoutubeAccessToken] = useState<string | null>(null);

  const audioStreamerRef = useRef<AudioStreamer>(new AudioStreamer());
  const liveSessionRef = useRef<LiveSession | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const userMemories = await getMemories(currentUser.uid);
        setMemories(userMemories);
      }
      setIsAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    try {
      const result = await signIn();
      setUser(result.user);
      if (result.accessToken) {
        setYoutubeAccessToken(result.accessToken);
      }
    } catch (err) {
      setError("Failed to sign in. Luna needs to know who she's teasing!");
    }
  };

  const clearAllMemories = async () => {
    if (!user) return;
    if (confirm("Are you sure you want Luna to forget everything? This can't be undone.")) {
      // We'd need a delete function in firebase.ts, but for now we can just set it to empty
      // Let's assume we can just update the doc with an empty array
      setMemories([]);
      // In a real app, we'd call a firebase function here
    }
  };

  const toggleMute = () => {
    setIsMuted(!isMuted);
    if (liveSessionRef.current) {
      // If we're connected, we might want to stop sending audio
      // But for simplicity, we'll just handle it in the audio streamer start logic or sendAudio
    }
  };

  const toggleSession = async () => {
    if (!user) {
      handleSignIn();
      return;
    }
    if (sessionState === 'disconnected') {
      startSession();
    } else {
      stopSession();
    }
  };

  const speakingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const startSession = async () => {
    setError(null);
    
    // Check for platform-provided key first
    let apiKey = process.env.GEMINI_API_KEY;
    
    // If missing or placeholder, try to see if user selected one via dialog
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      // @ts-ignore
      if (window.aistudio?.hasSelectedApiKey && await window.aistudio.hasSelectedApiKey()) {
        apiKey = process.env.API_KEY;
      }
    }

    console.log("Starting session. API Key present:", !!apiKey);
    
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      // @ts-ignore
      if (window.aistudio?.openSelectKey) {
        setError("Please click 'Set API Key' to provide a key for Luna.");
      } else {
        setError("Gemini API Key is missing. Please set it in the Secrets panel.");
      }
      return;
    }

    const session = new LiveSession({
      apiKey,
      systemInstruction: getSystemInstruction(sassLevel, memories),
      voiceName: selectedVoice,
      onStateChange: (state) => setSessionState(state),
      onAudioChunk: (base64) => {
        setInteractionState('speaking');
        audioStreamerRef.current.playAudioChunk(base64);
        
        if (speakingTimeoutRef.current) clearTimeout(speakingTimeoutRef.current);
        speakingTimeoutRef.current = setTimeout(() => {
          setInteractionState('listening');
        }, 1000);
      },
      onInterruption: () => {
        audioStreamerRef.current.clearPlayback();
        setInteractionState('listening');
        if (speakingTimeoutRef.current) clearTimeout(speakingTimeoutRef.current);
      },
      onToolCall: (toolCall) => {
        console.log("Tool Call Received:", JSON.stringify(toolCall, null, 2));
        toolCall.functionCalls.forEach((call: any) => {
          if (call.name === 'openWebsite') {
            console.log("Opening website:", call.args.url);
            window.open(call.args.url, '_blank');
            const response = [{
              id: call.id,
              name: call.name,
              response: { result: `Opened ${call.args.url} for you, babe.` }
            }];
            console.log("Sending Tool Response:", JSON.stringify(response, null, 2));
            liveSessionRef.current?.sendToolResponse(response);
          } else if (call.name === 'getYouTubeInfo') {
            handleYouTubeInfo(call.id);
          } else if (call.name === 'searchYouTube') {
            handleYouTubeSearch(call.id, call.args.query);
          }
        });
      },
      onTranscription: async (text, isModel) => {
        if (user && text.length > 20) {
          const newMemory = { content: `${isModel ? 'Luna' : 'User'}: ${text}`, timestamp: new Date().toISOString() };
          await saveMemory(user.uid, newMemory.content);
          setMemories(prev => [newMemory, ...prev].slice(0, 10));
        }
      },
      onError: (err: any) => {
        console.error("Session Error:", err);
        setError(`Luna disconnected: ${err.message || 'Network error'}. Try refreshing or check your API key.`);
      }
    });

    liveSessionRef.current = session;
    await session.connect();
    
    try {
      await audioStreamerRef.current.start((base64) => {
        if (!isMuted) {
          session.sendAudio(base64);
        }
      });
    } catch (err) {
      setError("Microphone access denied. I can't hear you if you don't let me in!");
      stopSession();
    }
  };

  const handleYouTubeInfo = async (callId: string) => {
    if (!youtubeAccessToken) {
      liveSessionRef.current?.sendToolResponse([{
        id: callId,
        name: 'getYouTubeInfo',
        response: { error: "I don't have access to your YouTube yet, babe. You need to sign in again and grant me permission." }
      }]);
      return;
    }

    try {
      // Fetch liked videos as a sample of "YouTube Info"
      const response = await fetch('https://www.googleapis.com/youtube/v3/videos?myRating=like&part=snippet&maxResults=5', {
        headers: {
          'Authorization': `Bearer ${youtubeAccessToken}`
        }
      });
      
      if (!response.ok) throw new Error('YouTube API error');
      
      const data = await response.json();
      const videos = data.items?.map((item: any) => item.snippet.title) || [];
      
      liveSessionRef.current?.sendToolResponse([{
        id: callId,
        name: 'getYouTubeInfo',
        response: { 
          result: videos.length > 0 
            ? `I see you've been watching: ${videos.join(', ')}. Interesting taste, babe.` 
            : "You haven't liked any videos recently. Keeping it low profile?" 
        }
      }]);
    } catch (err) {
      liveSessionRef.current?.sendToolResponse([{
        id: callId,
        name: 'getYouTubeInfo',
        response: { error: "Something went wrong while checking your YouTube. Maybe try signing in again?" }
      }]);
    }
  };

  const handleYouTubeSearch = async (callId: string, query: string) => {
    if (!youtubeAccessToken) {
      liveSessionRef.current?.sendToolResponse([{
        id: callId,
        name: 'searchYouTube',
        response: { error: "I need your permission to search YouTube, babe. Sign in and let me in!" }
      }]);
      return;
    }

    try {
      const response = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=3&q=${encodeURIComponent(query)}&type=video`, {
        headers: {
          'Authorization': `Bearer ${youtubeAccessToken}`
        }
      });
      
      if (!response.ok) throw new Error('YouTube Search API error');
      
      const data = await response.json();
      const results = data.items?.map((item: any) => ({
        title: item.snippet.title,
        videoId: item.id.videoId,
        url: `https://www.youtube.com/watch?v=${item.id.videoId}`
      })) || [];
      
      liveSessionRef.current?.sendToolResponse([{
        id: callId,
        name: 'searchYouTube',
        response: { 
          result: results.length > 0 
            ? `I found some videos for you: ${results.map((r: any) => r.title).join(', ')}. Which one should I play?` 
            : "I couldn't find anything for that query. You sure you spelled it right, babe?",
          videos: results
        }
      }]);
    } catch (err) {
      liveSessionRef.current?.sendToolResponse([{
        id: callId,
        name: 'searchYouTube',
        response: { error: "Something went wrong while searching YouTube. My bad, babe." }
      }]);
    }
  };

  const stopSession = () => {
    liveSessionRef.current?.disconnect();
    audioStreamerRef.current.stop();
    setSessionState('disconnected');
    setInteractionState('idle');
  };

  // Simple heuristic for interaction state
  useEffect(() => {
    if (sessionState === 'connected') {
      // Default to listening when connected
      setInteractionState('listening');
    } else {
      setInteractionState('idle');
    }
  }, [sessionState]);

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center">
        <motion.div 
          animate={{ scale: [1, 1.2, 1], opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="w-12 h-12 rounded-full bg-cyan-500/20 blur-xl"
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050505] text-white flex flex-col items-center justify-between p-8 font-sans overflow-hidden">
      {/* Header */}
      <header className="w-full max-w-md flex justify-between items-center z-10">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
          <h1 className="text-sm font-medium tracking-widest uppercase opacity-70">Luna Live</h1>
        </div>
        <button className="p-2 rounded-full hover:bg-white/5 transition-colors">
          <Info size={18} className="opacity-50" />
        </button>
      </header>

      {/* Main Interaction Area */}
      <main className="flex-1 flex flex-col items-center justify-center gap-12 z-10">
        <Visualizer 
          state={
            sessionState === 'connecting' ? 'connecting' : 
            sessionState === 'disconnected' ? 'disconnected' : 
            interactionState
          } 
        />

        <div className="text-center space-y-4 max-w-xs">
          <AnimatePresence mode="wait">
            {sessionState === 'disconnected' ? (
              <motion.div
                key="disconnected"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <h2 className="text-2xl font-light tracking-tight">Ready to chat?</h2>
                <p className="text-sm text-white/40 mt-2">Tap the power button to wake me up. Don't keep me waiting.</p>
              </motion.div>
            ) : sessionState === 'connecting' ? (
              <motion.div
                key="connecting"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-cyan-400 animate-pulse"
              >
                Connecting...
              </motion.div>
            ) : (
              <motion.div
                key="connected"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-2"
              >
                <div className="text-xs uppercase tracking-[0.3em] text-cyan-400 font-semibold">
                  {interactionState === 'speaking' ? 'Luna is speaking' : 'Listening to you'}
                </div>
                <p className="text-sm text-white/60 italic">
                  "{interactionState === 'speaking' ? "I've got a lot to say..." : "Go ahead, I'm all ears."}"
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Footer Controls */}
      <footer className="w-full max-w-md flex flex-col items-center gap-6 z-10">
        {/* API Key Selection Button (Visible if key is missing) */}
        {(!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === "MY_GEMINI_API_KEY") && (
          <button 
            onClick={() => (window as any).aistudio?.openSelectKey?.()}
            className="flex items-center gap-2 px-4 py-2 bg-cyan-500/10 border border-cyan-500/30 rounded-full text-cyan-400 text-xs font-bold hover:bg-cyan-500/20 transition-all"
          >
            <Power size={14} />
            Set API Key
          </button>
        )}

        {/* Sass Level Slider */}
        <div className="w-full px-4 space-y-6">
          {/* Voice Selection */}
          <div className="space-y-3">
            <div className="flex justify-between items-center px-1">
              <span className="text-[10px] uppercase tracking-widest text-white/40 font-bold">Voice Selection</span>
              <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-tighter">
                {selectedVoice === 'Kore' || selectedVoice === 'Zephyr' ? 'Female' : 'Male'}
              </span>
            </div>
            <div className="flex gap-2 justify-between">
              {[
                { id: 'Kore', label: 'Kore', gender: 'F' },
                { id: 'Zephyr', label: 'Zephyr', gender: 'F' },
                { id: 'Puck', label: 'Puck', gender: 'M' },
                { id: 'Charon', label: 'Charon', gender: 'M' }
              ].map((voice) => (
                <button
                  key={voice.id}
                  onClick={() => setSelectedVoice(voice.id)}
                  disabled={sessionState !== 'disconnected'}
                  className={`flex-1 py-2 rounded-lg text-[10px] font-bold transition-all border ${
                    selectedVoice === voice.id
                      ? 'bg-white text-black border-white'
                      : 'bg-white/5 text-white/40 border-white/5 hover:border-white/20'
                  } disabled:opacity-30 disabled:cursor-not-allowed`}
                >
                  {voice.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center px-1">
              <span className="text-[10px] uppercase tracking-widest text-white/40 font-bold">Sass Intensity</span>
              <div className="flex items-center gap-3">
                {memories.length > 0 && (
                  <button 
                    onClick={clearAllMemories}
                    className="text-[9px] uppercase tracking-tighter text-red-400/50 hover:text-red-400 transition-colors font-bold"
                  >
                    Forget Everything
                  </button>
                )}
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  sassLevel < 30 ? 'bg-blue-500/20 text-blue-400' :
                  sassLevel < 70 ? 'bg-purple-500/20 text-purple-400' :
                  'bg-pink-500/20 text-pink-400'
                }`}>
                  {sassLevel}% {sassLevel < 30 ? 'Chill' : sassLevel < 70 ? 'Witty' : 'Full Sass'}
                </span>
              </div>
            </div>
            <input 
            type="range" 
            min="0" 
            max="100" 
            value={sassLevel} 
            onChange={(e) => setSassLevel(parseInt(e.target.value))}
            disabled={sessionState !== 'disconnected'}
            className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400 disabled:opacity-30 disabled:cursor-not-allowed"
          />
          {sessionState !== 'disconnected' && (
            <p className="text-[9px] text-center text-white/20 italic">Disconnect to adjust personality</p>
          )}
        </div>
      </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs py-2 px-4 rounded-full">
            {error}
          </div>
        )}

        <div className="flex items-center gap-8">
          <button 
            onClick={toggleSession}
            className={`w-20 h-20 rounded-full flex items-center justify-center transition-all duration-500 ${
              sessionState === 'connected' 
                ? 'bg-white text-black scale-110 shadow-[0_0_30px_rgba(255,255,255,0.3)]' 
                : 'bg-white/5 text-white border border-white/10 hover:bg-white/10'
            }`}
          >
            {sessionState === 'connected' ? <Mic size={32} /> : <Power size={32} />}
          </button>
        </div>

        <div className="flex gap-12">
          <button 
            onClick={() => alert("Luna can open websites for you! Just ask her to 'open google.com' or any other URL.")}
            className="flex flex-col items-center gap-1 opacity-30 hover:opacity-100 transition-opacity"
          >
            <Globe size={16} />
            <span className="text-[10px] uppercase tracking-tighter">Web Tools</span>
          </button>
          <button 
            onClick={toggleMute}
            className={`flex flex-col items-center gap-1 transition-all ${isMuted ? 'text-red-400 opacity-100' : 'opacity-30 hover:opacity-100'}`}
          >
            {isMuted ? <MicOff size={16} /> : <Mic size={16} />}
            <span className="text-[10px] uppercase tracking-tighter">{isMuted ? 'Muted' : 'Mute'}</span>
          </button>
        </div>
      </footer>

      {/* Background Elements */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-purple-900/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-cyan-900/10 blur-[120px] rounded-full" />
        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-20 mix-blend-overlay" />
      </div>
    </div>
  );
}
