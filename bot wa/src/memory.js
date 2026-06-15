const MAX_HISTORY = 20;
const TTL_MS = 30 * 60 * 1000;

const store = new Map();

function getEntry(chatId) {
  const entry = store.get(chatId);
  if (!entry) return null;
  if (Date.now() - entry.lastUpdate > TTL_MS) {
    store.delete(chatId);
    return null;
  }
  return entry;
}

export function getHistory(chatId) {
  const entry = getEntry(chatId);
  return entry ? entry.messages : [];
}

export function appendHistory(chatId, role, content) {
  let entry = getEntry(chatId);
  if (!entry) {
    entry = { messages: [], lastUpdate: Date.now() };
    store.set(chatId, entry);
  }
  entry.messages.push({ role, content });
  if (entry.messages.length > MAX_HISTORY) {
    entry.messages.splice(0, entry.messages.length - MAX_HISTORY);
  }
  entry.lastUpdate = Date.now();
}

export function resetHistory(chatId) {
  return store.delete(chatId);
}
