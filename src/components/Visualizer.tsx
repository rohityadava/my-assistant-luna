/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { motion, AnimatePresence } from "motion/react";

interface VisualizerProps {
  state: 'disconnected' | 'connecting' | 'listening' | 'speaking';
}

export function Visualizer({ state }: VisualizerProps) {
  return (
    <div className="relative flex items-center justify-center w-64 h-64">
      {/* Background Glow */}
      <AnimatePresence>
        {state !== 'disconnected' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ 
              opacity: [0.3, 0.6, 0.3],
              scale: [1, 1.2, 1],
            }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ 
              duration: 3, 
              repeat: Infinity, 
              ease: "easeInOut" 
            }}
            className={`absolute inset-0 rounded-full blur-3xl ${
              state === 'connecting' ? 'bg-blue-500' :
              state === 'listening' ? 'bg-purple-500' :
              state === 'speaking' ? 'bg-pink-500' : 'bg-cyan-500'
            }`}
          />
        )}
      </AnimatePresence>

      {/* Outer Ring */}
      <motion.div
        animate={{ 
          rotate: state === 'connecting' ? 360 : 0,
          scale: state === 'listening' ? [1, 1.05, 1] : 1
        }}
        transition={{ 
          rotate: { duration: 2, repeat: Infinity, ease: "linear" },
          scale: { duration: 0.5, repeat: Infinity }
        }}
        className={`absolute inset-0 border-2 rounded-full border-dashed opacity-30 ${
          state === 'disconnected' ? 'border-gray-600' : 'border-cyan-400'
        }`}
      />

      {/* The Core Orb */}
      <motion.div
        animate={{
          scale: state === 'speaking' ? [1, 1.1, 1] : state === 'listening' ? [1, 0.95, 1] : 1,
          boxShadow: state === 'disconnected' 
            ? "0 0 20px rgba(0,0,0,0.5)" 
            : `0 0 40px ${
                state === 'connecting' ? 'rgba(59, 130, 246, 0.5)' :
                state === 'listening' ? 'rgba(168, 85, 247, 0.5)' :
                state === 'speaking' ? 'rgba(236, 72, 153, 0.5)' : 'rgba(34, 211, 238, 0.5)'
              }`
        }}
        transition={{ duration: 0.4, repeat: Infinity }}
        className={`relative w-32 h-32 rounded-full flex items-center justify-center overflow-hidden bg-black border-2 ${
          state === 'disconnected' ? 'border-gray-800' : 'border-white/20'
        }`}
      >
        {/* Inner Liquid Effect */}
        <motion.div
          animate={{
            y: state === 'speaking' ? [-10, 10, -10] : state === 'listening' ? [10, -10, 10] : 0,
          }}
          transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          className={`absolute inset-0 opacity-40 blur-xl ${
            state === 'connecting' ? 'bg-blue-600' :
            state === 'listening' ? 'bg-purple-600' :
            state === 'speaking' ? 'bg-pink-600' : 'bg-cyan-600'
          }`}
        />
        
        {/* Center Icon or Dot */}
        <div className={`w-4 h-4 rounded-full ${
          state === 'disconnected' ? 'bg-gray-700' : 'bg-white shadow-[0_0_10px_white]'
        }`} />
      </motion.div>

      {/* Waveform Bars (Simplified) */}
      {(state === 'listening' || state === 'speaking') && (
        <div className="absolute -bottom-12 flex gap-1 h-8 items-end">
          {[...Array(8)].map((_, i) => (
            <motion.div
              key={i}
              animate={{ 
                height: [8, Math.random() * 24 + 8, 8],
              }}
              transition={{ 
                duration: 0.3, 
                repeat: Infinity, 
                delay: i * 0.05 
              }}
              className={`w-1 rounded-full ${
                state === 'listening' ? 'bg-purple-400' : 'bg-pink-400'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
