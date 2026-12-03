import { useCallback, useState } from "react";

const KEY = "fharqa-reviewer";

function read(): string {
  try {
    return window.localStorage.getItem(KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function useReviewer(): [string, (value: string) => void] {
  const [name, setName] = useState<string>(() => read());

  const update = useCallback((value: string) => {
    setName(value);
    try {
      window.localStorage.setItem(KEY, value.trim());
    } catch {
      // localStorage may be unavailable; the session value still works.
    }
  }, []);

  return [name, update];
}

export function requireReviewer(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Set a reviewer name before recording human decisions.");
  }
  return trimmed;
}
