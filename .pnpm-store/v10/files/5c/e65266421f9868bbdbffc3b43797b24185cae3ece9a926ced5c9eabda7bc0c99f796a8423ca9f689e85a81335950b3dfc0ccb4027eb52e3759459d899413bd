// JSON output is often longer than 64 kb. Wait for the write to actually flush
// (the callback fires once the chunk has been handled, not merely buffered) so
// the output isn't truncated when stdout is a pipe.
export async function write(data, out) {
    return new Promise((resolve, reject) => {
        const onDone = (err) => {
            if (err && !isClosedPipeError(err))
                reject(err);
            else
                resolve();
        };
        // A failed write also emits "error" after calling its callback, which would
        // crash the process without a listener. Leave it attached in that case.
        out.once("error", onDone);
        out.write(data + "\n", (err) => {
            if (!err)
                out.off("error", onDone);
            onDone(err);
        });
    });
}
// The reader closed the pipe before reading everything, as in `attw | head`.
// The second code is for writes attempted after that.
function isClosedPipeError(err) {
    return err.code === "EPIPE" || err.code === "ERR_STREAM_DESTROYED";
}
//# sourceMappingURL=write.js.map