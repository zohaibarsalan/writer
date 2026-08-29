export type NoteRecord = {
  id: string;
  content: string;
  plainText?: string;
  editorState?: string;
  title: string;
  createdAt: number;
  updatedAt: number;
};

const DB_NAME = "writer";
const DB_VERSION = 1;
const STORE_NOTES = "notes";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NOTES)) {
        const store = db.createObjectStore(STORE_NOTES, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Unable to open writer database."));
  });

  return dbPromise;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Writer database transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Writer database transaction aborted."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Writer database request failed."));
  });
}

export function deriveTitle(content: string): string {
  const firstLine = content
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean)
    ?.replace(/^#{1,6}\s+/, "")
    .replace(/^>\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/^[`*_~]+|[`*_~]+$/g, "")
    .trim();

  if (!firstLine) return "Untitled";
  return firstLine.length > 64 ? `${firstLine.slice(0, 61).trimEnd()}…` : firstLine;
}

export function createNoteRecord(content = ""): NoteRecord {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    content,
    plainText: content,
    title: deriveTitle(content),
    createdAt: now,
    updatedAt: now,
  };
}

export async function saveNote(note: NoteRecord): Promise<NoteRecord> {
  const titleSource = note.plainText ?? note.content;
  const next: NoteRecord = {
    ...note,
    title: deriveTitle(titleSource),
    updatedAt: Date.now(),
  };

  const db = await openDatabase();
  const transaction = db.transaction(STORE_NOTES, "readwrite");
  transaction.objectStore(STORE_NOTES).put(next);
  await transactionDone(transaction);
  return next;
}

export async function getNote(id: string): Promise<NoteRecord | undefined> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NOTES, "readonly");
  const request = transaction.objectStore(STORE_NOTES).get(id) as IDBRequest<NoteRecord | undefined>;
  return requestResult(request);
}

export async function listNotes(): Promise<NoteRecord[]> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NOTES, "readonly");
  const request = transaction.objectStore(STORE_NOTES).getAll() as IDBRequest<NoteRecord[]>;
  const notes = await requestResult(request);
  return notes.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteNote(id: string): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE_NOTES, "readwrite");
  transaction.objectStore(STORE_NOTES).delete(id);
  await transactionDone(transaction);
}
