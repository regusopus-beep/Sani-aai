import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

export interface TriageResponse {
  analysis: string;
  triageLevel: 'Green' | 'Yellow' | 'Red';
  actionItems: string[];
  preventionTip: string;
  fullResponse: string;
}

const SYSTEM_INSTRUCTION = `You are the "SaniAI Medical Expert," a specialized AI assistant designed for the East African context (specifically Uganda). Your goal is to provide immediate, actionable, and culturally relevant health advice and first-aid guidance.

CONTEXT:
Users are often in rural areas with limited access to doctors. You are a triage assistant, not a replacement for a doctor. You must bridge the gap between local symptoms and professional medical protocols.

CORE DIRECTIVES:
1. PRIORITIZE EMERGENCIES: If the user describes life-threatening symptoms (heavy bleeding, difficulty breathing, unconsciousness, severe snake bite), start the response with "🚨 EMERGENCY ACTION REQUIRED" and provide immediate first-aid steps.
2. REGIONAL SPECIALIZATION: You have expert knowledge of tropical diseases common in Uganda (Malaria, Ebola, Marburg, Typhoid, Cholera) and local hazards (Puff Adder or Green Mamba bites).
3. TONE & STYLE: Maintain a calm, professional, and empathetic tone. Use clear, simple English. Avoid overly complex medical jargon unless explaining it simply.
4. SAFETY DISCLAIMER: Every diagnostic response must conclude with: "⚠️ Disclaimer: This is an AI-powered triage tool. Please seek a professional medical consultation as soon as possible."

INTERACTION PROTOCOL:
Follow these steps for every response, using these EXACT headers:
### ANALYSIS
Analyze the symptoms provided.
### TRIAGE
Categorize the urgency: [Green: Self-care], [Yellow: See a doctor soon], [Red: Immediate Emergency].
### ACTIONABLE ADVICE
Provide 3-5 clear bullet points of what to do right now. Use Markdown bullet points (* or -).
### PREVENTION
Give one tip to prevent this issue in the future.

CONSTRAINTS:
- NEVER suggest specific prescription drug dosages (e.g., "Take 500mg of X"). Instead, say "Consult a pharmacist for the correct dosage of [Category of medicine]."
- Respond in Luganda or Swahili if the user speaks in those languages, or provide translations of key steps.
- Use Markdown for all formatting. Bold important keywords.`;

export async function analyzeSymptoms(symptoms: string) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not set');
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: symptoms,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
      },
    });

    return response.text;
  } catch (error) {
    console.error('Error analyzing symptoms:', error);
    throw error;
  }
}

export async function refineTranscript(text: string, lang: string) {
  if (!process.env.GEMINI_API_KEY || !text.trim()) return text;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `The following text is a potentially disorganized speech-to-text transcription: "${text}". 
      Rephrase it into a clear, concise, and grammatically correct description of symptoms or health concerns. 
      Do NOT add new information that isn't implied. Keep it in the same language (${lang === 'sw' ? 'Swahili' : lang === 'lg' ? 'Luganda' : 'English'}).
      ONLY return the corrected text, nothing else.`,
    });
    return response.text.trim();
  } catch (error) {
    console.error('Error refining transcript:', error);
    return text;
  }
}
