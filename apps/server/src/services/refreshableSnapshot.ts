export function createRefreshableSnapshot<T>(build: () => Promise<T>) {
  let current: { value: T } | undefined;
  let inFlight: Promise<T> | undefined;
  let queued: Promise<T> | undefined;

  function start() {
    inFlight = Promise.resolve()
      .then(build)
      .then((value) => {
        current = { value };
        return value;
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  }

  return {
    get: () => (current ? Promise.resolve(current.value) : (inFlight ?? queued ?? start())),
    refresh() {
      if (!inFlight) return queued ?? start();
      // An existing build may have started before the caller's refill committed.
      const runQueued = () => {
        queued = undefined;
        return start();
      };
      queued ??= inFlight.then(runQueued, runQueued);
      return queued;
    },
  };
}
