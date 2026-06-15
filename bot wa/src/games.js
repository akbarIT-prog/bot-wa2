const GAME_TTL_MS = 5 * 60 * 1000;

const tebakGambar = new Map();

export function startTebak(chatId, jawaban, clue) {
  tebakGambar.set(chatId, { jawaban: jawaban.toLowerCase(), clue, startedAt: Date.now() });
}

export function getTebak(chatId) {
  const game = tebakGambar.get(chatId);
  if (!game) return null;
  if (Date.now() - game.startedAt > GAME_TTL_MS) {
    tebakGambar.delete(chatId);
    return null;
  }
  return game;
}

export function endTebak(chatId) {
  const game = tebakGambar.get(chatId);
  tebakGambar.delete(chatId);
  return game;
}

export function checkJawaban(chatId, guess) {
  const game = getTebak(chatId);
  if (!game) return { active: false };
  const benar = guess.toLowerCase().trim() === game.jawaban;
  if (benar) tebakGambar.delete(chatId);
  return { active: true, benar, jawaban: game.jawaban };
}
