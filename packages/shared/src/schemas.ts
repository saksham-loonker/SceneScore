import { z } from "zod";
export const ALL_MOODS = ["neutral","warm","playful","reflective","tense","triumphant","melancholy"] as const;
export const MoodSchema = z.enum(ALL_MOODS);
export type Mood = z.infer<typeof MoodSchema>;
export const LicenceModeSchema = z.enum(["cc0-only","cc0-and-cc-by"]);
export type LicenceMode = z.infer<typeof LicenceModeSchema>;
const webUrl = z.string().max(2048).url().refine(v => {
  try { const u = new URL(v); return ["http:","https:"].includes(u.protocol) && !u.username && !u.password; } catch { return false; }
}, "Use an HTTP(S) URL without credentials");
export const MusicRecommendationSchema = z.object({
  mood: MoodSchema, intensity: z.number().finite().min(0).max(1),
  confidence: z.number().finite().min(0).max(1), explanation: z.string().trim().min(1).max(240),
  trackId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).nullable(),
}).strict();
export type MusicRecommendation = z.infer<typeof MusicRecommendationSchema>;
export const TrackSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), title: z.string().trim().min(1).max(200),
  creator: z.string().trim().min(1).max(200), sourceUrl: webUrl,
  licence: z.enum(["CC0-1.0","CC-BY-3.0","CC-BY-4.0"]), licenceUrl: webUrl,
  attribution: z.string().trim().min(1).max(2000), modifications: z.array(z.string().max(200)).max(20).default([]),
  moods: z.array(MoodSchema).min(1).max(7).refine(v => new Set(v).size === v.length, "Duplicate mood"),
  intensity: z.number().finite().min(0).max(1), instrumental: z.literal(true),
  relativeAudioPath: z.string().min(1).max(200).refine(v => !v.includes("..") && !/[\\:\0]/.test(v) && !v.startsWith("/"), "Unsafe audio path"),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), durationSeconds: z.number().finite().positive().max(7200),
  enabled: z.boolean(),
  verification: z.object({
    status: z.enum(["pending","approved","rejected"]), evidenceUrl: webUrl,
    reviewedAt: z.string().datetime().nullable(), reviewedBy: z.string().trim().max(100).nullable(),
    licenceNotice: z.string().trim().min(1).max(4000),
  }).strict(),
}).strict().superRefine((t, ctx) => {
  const expected = {"CC0-1.0":"https://creativecommons.org/publicdomain/zero/1.0/","CC-BY-3.0":"https://creativecommons.org/licenses/by/3.0/","CC-BY-4.0":"https://creativecommons.org/licenses/by/4.0/"}[t.licence];
  if (t.licenceUrl !== expected) ctx.addIssue({code:"custom", path:["licenceUrl"], message:"Licence URL does not match licence"});
  if (t.verification.status === "approved" && (!t.verification.reviewedAt || !t.verification.reviewedBy))
    ctx.addIssue({code:"custom", path:["verification"], message:"Approval needs a dated reviewer and evidence"});
});
export type Track = z.infer<typeof TrackSchema>;
export interface DemoTrack {
 id:string; title:string; creator:string; moods:Mood[]; intensity:number; instrumental:true; enabled:boolean;
 synthetic:true; durationSeconds:number; audioUrl:string;
}
export type PlaybackTrack = Track | DemoTrack;
export const CatalogueManifestSchema = z.object({schemaVersion:z.literal(1), tracks:z.array(TrackSchema).max(20000)}).strict()
  .superRefine((m,ctx) => {
    for (const field of ["id","sha256"] as const) if (new Set(m.tracks.map(t=>t[field])).size !== m.tracks.length)
      ctx.addIssue({code:"custom",message:`Duplicate ${field}`});
  });
export type CatalogueManifest = z.infer<typeof CatalogueManifestSchema>;
export function parseRecommendation(content: string, offered: readonly Track[]): MusicRecommendation {
  if (BufferSafeLength(content) > 8192) throw new Error("Recommendation too large");
  const rec = MusicRecommendationSchema.parse(JSON.parse(content));
  if (rec.trackId !== null && !offered.some(t=>t.id===rec.trackId && t.moods.includes(rec.mood)))
    throw new Error("Track is not an offered match for the mood");
  return rec;
}
function BufferSafeLength(s: string) { return new TextEncoder().encode(s).length; }
