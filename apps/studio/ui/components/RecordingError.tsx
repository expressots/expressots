import { X } from "lucide-react";
import { useSocket } from "../contexts/socket-context";

/**
 * Why recording could not be turned on, or records nothing at present. It says what to do, so it gets the
 * full width and is never cut off.
 */
export function RecordingError() {
  const { recordingError, dismissRecordingError } = useSocket();
  if (!recordingError) return null;

  return (
    <div
      role="alert"
      className="flex items-center gap-3 px-6 py-2 text-sm text-error-500 bg-error-500/10 border-b border-error-500/30"
    >
      <span className="flex-1">{recordingError}</span>
      <button
        onClick={dismissRecordingError}
        className="studio-icon-btn"
        title="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
