export type CredentialIdentity = "email" | "username" | "unknown";

export interface LoginFieldElement {
  role?: string;
  name?: string;
  type?: string;
  tag?: string;
}

export interface LoginFieldPage {
  url: string;
  elements: LoginFieldElement[];
}

export interface LoginFields {
  required: boolean;
  identity: CredentialIdentity;
  loginUrl: string | null;
}

const EMPTY: LoginFields = { required: false, identity: "unknown", loginUrl: null };

/**
 * Reads the observed login form to decide what the app actually asks for.
 * A password input on a page is the signal that credentials are needed; the
 * sibling text/email input tells us whether it expects an email or a username.
 */
export function detectLoginFields(pages: LoginFieldPage[]): LoginFields {
  for (const page of pages) {
    const password = page.elements.find(
      (element) => element.type === "password" || element.role === "password",
    );
    if (!password) continue;

    const candidates = page.elements.filter((element) => element !== password);
    const emailField = candidates.find(
      (element) =>
        element.type === "email" || /\b(e-?mail|email address|correo)\b/i.test(element.name ?? ""),
    );
    const userField = candidates.find(
      (element) =>
        (element.role === "textbox" ||
          element.tag === "input" ||
          element.type === "text") &&
        /\b(user\s?name|username|user|login|account|akun)\b/i.test(element.name ?? ""),
    );

    const identity: CredentialIdentity = emailField
      ? "email"
      : userField
        ? "username"
        : "unknown";

    return { required: true, identity, loginUrl: page.url };
  }
  return EMPTY;
}
