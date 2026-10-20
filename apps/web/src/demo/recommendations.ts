import { Mood } from "@scenescore/shared";

export interface MockRecommendation {
  mood: Mood;
  intensity: number;
  confidence: number;
  explanation: string;
  trackId: string | null;
}

export function getMockRecommendations(mood: Mood, intensity: number): MockRecommendation[] {
  return [
    { mood: "warm", intensity: 0.25, confidence: 0.88, explanation: "Friendly conversation tone", trackId: null },
    { mood: "warm", intensity: 0.28, confidence: 0.91, explanation: "Appreciative and warm", trackId: null },
    { mood: "playful", intensity: 0.45, confidence: 0.87, explanation: "Humorous story", trackId: null },
    { mood: "playful", intensity: 0.48, confidence: 0.92, explanation: "Shared joking continues", trackId: null },
  ];
}
