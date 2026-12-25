/** Says of a redirect where it leads, and that it was not followed. */

interface RedirectNoteProps {
  status: number;
  headers: Record<string, string>;
}

export function RedirectNote({ status, headers }: RedirectNoteProps) {
  const location = headers.location;
  if (status < 300 || status > 399 || !location) return null;
  return (
    <p className="px-4 py-3 border-b border-white/[0.06] text-sm text-gray-400">
      Redirect to{" "}
      <code className="font-mono text-gray-200 break-all">{location}</code>. It
      was not followed.
    </p>
  );
}
