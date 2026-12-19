export function openQuestionHistory(game) {
  const key = 'cognitive-arcade:questions:' + game;
  return new SessionQuestionHistory(key);
}

class SessionQuestionHistory extends Set {
  constructor(key) {
    super();
    this.key = key;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      if (Array.isArray(saved)) {
        for (const signature of saved) {
          if (typeof signature === 'string') super.add(signature);
        }
      }
    } catch {
      // Keep the in-memory history when browser storage is unavailable.
    }
  }

  add(signature) {
    if (this.has(signature)) return this;
    super.add(signature);
    try {
      sessionStorage.setItem(this.key, JSON.stringify([...this]));
    } catch {
      // The current game still avoids repeats when storage is full.
    }
    return this;
  }

  clear() {
    super.clear();
    try {
      sessionStorage.removeItem(this.key);
    } catch {
      // The current history is already reset.
    }
  }
}
