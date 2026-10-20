export interface DialoguePoint {
  timeMs: number;
  direction: string;
  mockedMood: string;
  confidence: number;
}

export const DEMO_DIALOGUE: DialoguePoint[] = [
  { timeMs: 0, direction: "Calm introductions", mockedMood: "neutral", confidence: 0.9 },
  { timeMs: 15000, direction: "Friendly plans for a shared meal", mockedMood: "warm", confidence: 0.88 },
  { timeMs: 30000, direction: "More appreciative conversation", mockedMood: "warm", confidence: 0.91 },
  { timeMs: 45000, direction: "Same friendly tone", mockedMood: "warm", confidence: 0.90 },
  { timeMs: 60000, direction: "Unclear remark", mockedMood: "warm", confidence: 0.45 },
  { timeMs: 75000, direction: "Humorous story", mockedMood: "playful", confidence: 0.87 },
  { timeMs: 90000, direction: "Shared joking continues", mockedMood: "playful", confidence: 0.92 },
  { timeMs: 105000, direction: "Mocked API failure", mockedMood: "playful", confidence: 0.30 },
  { timeMs: 120000, direction: "End of scripted dialogue", mockedMood: "playful", confidence: 0.5 },
];
