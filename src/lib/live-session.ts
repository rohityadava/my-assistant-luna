/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type, Modality, ThinkingLevel } from "@google/genai";

export interface LiveSessionConfig {
  apiKey: string;
  model?: string;
  systemInstruction?: string;
  onAudioChunk?: (base64: string) => void;
  onInterruption?: () => void;
  onStateChange?: (state: 'disconnected' | 'connecting' | 'connected') => void;
  onToolCall?: (toolCall: any) => void;
  onTranscription?: (text: string, isModel: boolean) => void;
  onError?: (error: any) => void;
  voiceName?: string;
}

export class LiveSession {
  private ai: any;
  private connection: any;
  private state: 'disconnected' | 'connecting' | 'connected' = 'disconnected';

  constructor(private config: LiveSessionConfig) {
    this.ai = new GoogleGenAI({ apiKey: config.apiKey });
  }

  async connect() {
    if (this.state !== 'disconnected') return;
    
    this.setState('connecting');
    
    try {
      this.connection = await this.ai.live.connect({
        model: this.config.model || "gemini-3.1-flash-live-preview",
        callbacks: {
          onopen: () => {
            this.setState('connected');
            console.log("Live Session Connected");
          },
          onmessage: async (message: any) => {
            // console.log("Live Message:", message); // Commented out to reduce noise, but kept for debugging
            // Handle audio output
            const base64Audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
            if (base64Audio) {
              this.config.onAudioChunk?.(base64Audio);
            }

            // Handle interruption
            if (message.serverContent?.interrupted) {
              this.config.onInterruption?.();
            }

            // Handle tool calls
            const toolCall = message.toolCall;
            if (toolCall) {
              this.config.onToolCall?.(toolCall);
            }

            // Handle transcriptions
            const modelTranscript = message.serverContent?.modelTurn?.parts?.[0]?.text;
            if (modelTranscript) {
              this.config.onTranscription?.(modelTranscript, true);
            }

            const userTranscript = message.serverContent?.userTurn?.parts?.[0]?.text;
            if (userTranscript) {
              this.config.onTranscription?.(userTranscript, false);
            }
          },
          onclose: (event: any) => {
            console.log("Live Session Closed:", event);
            this.disconnect();
          },
          onerror: (error: any) => {
            console.error("Live API Error Object:", error);
            this.config.onError?.(error);
            // Don't disconnect immediately to allow the UI to show the error if needed
            // But we must clean up the connection
            this.connection = null;
            this.setState('disconnected');
          }
        },
        config: {
          systemInstruction: this.config.systemInstruction,
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: this.config.voiceName || "Kore" } },
          },
          generationConfig: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            temperature: 0.9,
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [
            {
              functionDeclarations: [
                {
                  name: "openWebsite",
                  description: "Opens a website in a new tab for the user.",
                  parameters: {
                    type: Type.OBJECT,
                    properties: {
                      url: {
                        type: Type.STRING,
                        description: "The full URL of the website to open.",
                      },
                    },
                    required: ["url"],
                  },
                },
                {
                  name: "getYouTubeInfo",
                  description: "Fetches information about the user's YouTube activity (like recently liked videos).",
                },
                {
                  name: "searchYouTube",
                  description: "Searches YouTube for videos based on a query and returns a list of results.",
                  parameters: {
                    type: Type.OBJECT,
                    properties: {
                      query: {
                        type: Type.STRING,
                        description: "The search query (e.g., 'funny cat videos').",
                      },
                    },
                    required: ["query"],
                  },
                },
              ],
            },
          ],
        },
      });

    } catch (error) {
      console.error("Failed to connect to Live API:", error);
      this.setState('disconnected');
    }
  }

  sendAudio(base64: string) {
    if (this.state !== 'connected' || !this.connection) return;
    this.connection.sendRealtimeInput({
      audio: { data: base64, mimeType: "audio/pcm;rate=16000" },
    });
  }

  sendToolResponse(toolResponses: any[]) {
    if (this.state !== 'connected' || !this.connection) return;
    this.connection.sendRealtimeInput({
      toolResponse: {
        functionResponses: toolResponses
      }
    });
  }

  disconnect() {
    this.connection?.close();
    this.connection = null;
    this.setState('disconnected');
  }

  private setState(state: 'disconnected' | 'connecting' | 'connected') {
    this.state = state;
    this.config.onStateChange?.(state);
  }
}
