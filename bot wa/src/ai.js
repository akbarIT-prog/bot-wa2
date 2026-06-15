import 'dotenv/config';

const PROVIDER = process.env.AI_PROVIDER || 'groq';
const SYSTEM_PROMPT =
  'Kamu adalah asisten WhatsApp yang ramah, jawab singkat dan natural dalam bahasa Indonesia kecuali user pakai bahasa lain.';

const GROQ_TEXT_MODEL = process.env.GROQ_TEXT_MODEL || 'llama-3.3-70b-versatile';
const GROQ_VISION_MODEL = process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct';
const GROQ_AUDIO_MODEL = process.env.GROQ_AUDIO_MODEL || 'whisper-large-v3-turbo';

async function callGroqChat(messages, model = GROQ_TEXT_MODEL) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY belum di-set di .env');

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0.7 }),
  });
  if (!res.ok) throw new Error(`Groq error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '(kosong)';
}

async function callGroqAudio(audioBuffer, mimeType) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY belum di-set di .env');

  const ext = mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a' : 'ogg';
  const blob = new Blob([audioBuffer], { type: mimeType });
  const form = new FormData();
  form.append('file', blob, `audio.${ext}`);
  form.append('model', GROQ_AUDIO_MODEL);
  form.append('response_format', 'json');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Groq audio error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.text ?? '';
}

export async function askAI(prompt, history = []) {
  if (PROVIDER !== 'groq') return `(AI provider "${PROVIDER}" belum didukung di build ini.)`;
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: prompt },
  ];
  return callGroqChat(messages);
}

export async function askAIVision(prompt, imageBase64, mimeType = 'image/jpeg') {
  if (PROVIDER !== 'groq') return '(Vision baru didukung untuk Groq.)';
  const dataUrl = `data:${mimeType};base64,${imageBase64}`;
  const messages = [
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt || 'Tolong jelaskan gambar ini dalam bahasa Indonesia.' },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    },
  ];
  return callGroqChat(messages, GROQ_VISION_MODEL);
}

export async function askAIAudio(audioBase64, mimeType = 'audio/ogg') {
  if (PROVIDER !== 'groq') return '(Voice note baru didukung untuk Groq.)';
  const buffer = Buffer.from(audioBase64, 'base64');
  const transcript = await callGroqAudio(buffer, mimeType);
  if (!transcript.trim()) return '(Voice note kosong atau tidak terdengar.)';
  const reply = await askAI(transcript);
  return `🎙️ _Kamu bilang:_ ${transcript}\n\n${reply}`;
}

export async function translateAI(targetLang, text) {
  const prompt = `Translate teks berikut ke bahasa "${targetLang}". Berikan hanya hasil translate-nya saja, tanpa penjelasan tambahan.\n\nTeks: ${text}`;
  return askAI(prompt);
}

export async function generateImage(prompt) {
  const seed = Math.floor((Date.now() * 9301 + 49297) % 233280);
  const endpoints = [
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&seed=${seed}`,
    `https://api.deepai.org/api/text2img?text=${encodeURIComponent(prompt)}`,
  ];
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'image/png,image/jpeg,image/*,*/*',
        },
      });
      if (!res.ok) continue;
      const ct = res.headers.get('content-type') || '';
      if (!ct.startsWith('image/')) continue;
      const arrBuf = await res.arrayBuffer();
      return { base64: Buffer.from(arrBuf).toString('base64'), mimeType: ct };
    } catch {
      continue;
    }
  }
  throw new Error('Semua image generator gratis sedang tidak tersedia. Coba lagi nanti.');
}

export async function generateTebakKata() {
  const prompt =
    'Buatkan satu kata/objek/hewan/tempat/tokoh terkenal yang menarik untuk ditebak dalam game tebak kata (bahasa Indonesia). Berikan response dalam format JSON valid (tanpa markdown, tanpa ```), persis seperti: {"jawaban":"<nama 1-2 kata huruf kecil>","clue":"<3 petunjuk terpisah dipisah dengan tanda |, jangan menyebut nama jawaban>"}';
  const text = await askAI(prompt);
  const cleaned = text.replace(/```json|```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(match ? match[0] : cleaned);
  return { jawaban: parsed.jawaban.toLowerCase().trim(), clue: parsed.clue };
}

export async function generateTebakGambar() {
  const prompt =
    'Buatkan satu objek/benda/hewan/tempat acak yang menarik untuk ditebak (bahasa Indonesia). Berikan response dalam format JSON valid (tanpa markdown), persis seperti: {"jawaban":"<nama objek 1-2 kata huruf kecil>","clue":"<deskripsi visual 1 kalimat tanpa menyebut nama objek>","imagePrompt":"<prompt bahasa inggris untuk generate gambar realistis objek tersebut>"}';
  const text = await askAI(prompt);
  const cleaned = text.replace(/```json|```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(match ? match[0] : cleaned);
  const img = await generateImage(parsed.imagePrompt);
  return { jawaban: parsed.jawaban.toLowerCase().trim(), clue: parsed.clue, image: img };
}
