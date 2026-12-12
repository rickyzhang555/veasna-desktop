// Plain words for how well a contact's devices take quantum-safe key wraps (PROTOCOL §2.4).

export type PqStatus = "safe" | "partial" | "none" | "";

/** A heading and one sentence for the profile, or null when there is nothing to say. */
export function pqLine(status: PqStatus, name: string): { title: string; text: string } | null {
  const who = name || "this person";
  switch (status) {
    case "safe":
      return {
        title: "🛡️ Quantum-safe",
        text: `Your messages with ${who} use keys that stay safe even against future quantum computers.`,
      };
    case "partial":
      return {
        title: "🛡️ Partly quantum-safe",
        text: `Some of ${who}'s devices use quantum-safe keys. The others need the latest app.`,
      };
    case "none":
      return {
        title: "Not quantum-safe yet",
        text: `Your messages are encrypted. For quantum-safe keys too, ${who} needs the latest app.`,
      };
    default:
      return null;
  }
}
