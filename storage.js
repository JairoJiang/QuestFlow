import { fresh } from './model.js';
const db = new Promise((resolve, reject) => {
  const request = indexedDB.open('questflow', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('state');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
export const repository = {
  async read(key = 'current', fallback = fresh) {
    const database = await db;
    return new Promise((resolve,reject) => {
      const request = database.transaction('state').objectStore('state').get(key);
      request.onsuccess = () => resolve(request.result ?? fallback());
      request.onerror = () => reject(request.error);
    });
  },
  async update(change, key = 'current', fallback = fresh) {
    const database = await db;
    return new Promise((resolve,reject) => {
      const transaction = database.transaction('state','readwrite');
      const store = transaction.objectStore('state');
      const request = store.get(key);
      let next, error;
      request.onsuccess = () => {
        try {
          next = change(request.result ?? fallback());
          store.put(next,key);
        } catch (cause) { error = cause; transaction.abort(); }
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onabort = () => reject(error ?? transaction.error);
    });
  }
};
