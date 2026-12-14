const attemptParam = "cmuMapsAuthAttempt";

const splitURL = (url: string) => {
  const [withoutFragment = "", fragment = ""] = url.split(/#(.*)/s);
  const [destination = "", query = ""] = withoutFragment.split(/\?(.*)/s);
  return { destination, params: new URLSearchParams(query), fragment };
};

export const safariAuthReturnPath = (path: string, attempt: string) => {
  const { destination, params, fragment } = splitURL(path);
  params.set(attemptParam, attempt);
  return { path: destination, queryParams: Object.fromEntries(params), fragment };
};

export const isSafariAuthCallback = (path: string) => splitURL(path).params.has(attemptParam);

export const matchesSafariAuthCallback = (incoming: string, expected: string) => {
  const actual = splitURL(incoming);
  const target = splitURL(expected);
  const cookies = actual.params.getAll("cookie");
  if (cookies.length !== 1 || !cookies[0] || !target.params.get(attemptParam)) return false;
  actual.params.delete("cookie");
  actual.params.sort();
  target.params.sort();
  // Match the entire destination, including Expo Go's host and port and the attempt nonce.
  return (
    actual.destination === target.destination &&
    actual.fragment === target.fragment &&
    actual.params.toString() === target.params.toString()
  );
};
