import { beforeEach, expect, test, vi } from "vite-plus/test";
import type { ReactElement } from "react";

const h = vi.hoisted(() => ({
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  cursor: 0,
  refCursor: 0,
  effect: undefined as (() => void | (() => void)) | undefined,
  send: vi.fn(),
  mail: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = h.cursor++;
    if (!(i in h.states)) h.states[i] = initial;
    return [
      h.states[i],
      (value: unknown) => {
        h.states[i] = value;
      },
    ];
  },
  useRef: (initial: unknown) => {
    const i = h.refCursor++;
    return h.refs[i] ?? (h.refs[i] = { current: initial });
  },
  useEffect: (effect: () => void | (() => void)) => {
    h.effect = effect;
  },
}));
vi.mock("react-native", () => ({
  Linking: { openURL: h.mail },
  Modal: "Modal",
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
  TextInput: "TextInput",
  Platform: { OS: "ios", Version: 27 },
}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { version: "1.2" } } }));
vi.mock("lucide-react-native", () => ({ X: "X" }));
vi.mock("@/api/reports", () => ({ submitAnonymousReport: h.send }));
vi.mock("@/theme", () => ({ theme: {} }));
vi.mock("@/content/about", () => ({ reportEmail: "ops+cmumaps@scottylabs.org" }));
import { ReportSheet, buildBody, buildReport } from "./ReportSheet";

type Node = ReactElement<Record<string, unknown>>;
const nodes = (node: Node): Node[] => {
  const children = node.props.children;
  return [
    node,
    ...(Array.isArray(children) ? children.flat(Infinity) : [children])
      .filter((child): child is Node =>
        Boolean(child && typeof child === "object" && "props" in child),
      )
      .flatMap(nodes),
  ];
};
const dismiss = vi.fn();
const render = (visible = true) => {
  h.cursor = 0;
  h.refCursor = 0;
  return nodes(ReportSheet({ visible, context: { path: "/A?src=B" }, onDismiss: dismiss }));
};
const action = (tree: Node[], label: string) =>
  tree.findLast(
    (n) =>
      n.type === "Pressable" &&
      nodes(n).some((child) => child.type === "Text" && child.props.children === label),
  )!;
const enter = (text: string) => {
  const input = render().find((n) => n.type === "TextInput")!;
  (input.props.onChangeText as (text: string) => void)(text);
};
const press = (node: Node) => (node.props.onPress as () => void)();
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

beforeEach(() => {
  h.states = [];
  h.refs = [];
  vi.clearAllMocks();
});

test("top-right close button dismisses the report", () => {
  const close = render().find((node) => node.props.accessibilityLabel === "Close report")!;
  press(close);
  expect(dismiss).toHaveBeenCalledTimes(1);
});

test("blank input disables both actions and both share email-equivalent context", async () => {
  const tree = render();
  expect(action(tree, "Email").props.disabled).toBe(true);
  expect(action(tree, "Anonymous report").props.disabled).toBe(true);
  enter("  issue  ");
  h.mail.mockResolvedValue(undefined);
  press(action(render(), "Email"));
  await flush();
  const report = buildReport("issue", { path: "/A?src=B" });
  expect(h.mail).toHaveBeenCalledWith(
    expect.stringContaining(encodeURIComponent(buildBody(report))),
  );
  expect(dismiss).toHaveBeenCalled();
});

test("anonymous success confirms delivery and disables duplicate submission", async () => {
  h.send.mockResolvedValue(undefined);
  enter("issue");
  press(action(render(), "Anonymous report"));
  expect(action(render(), "Email").props.disabled).toBe(true);
  await flush();
  expect(h.send).toHaveBeenCalledWith(buildReport("issue", { path: "/A?src=B" }));
  expect(render().some((n) => n.props.children === "Report sent. Thank you!")).toBe(true);
  expect(action(render(), "Anonymous report").props.disabled).toBe(true);
});

test("failure retains the draft and allows retry", async () => {
  h.send.mockRejectedValue(new Error("Try again"));
  enter("issue");
  press(action(render(), "Anonymous report"));
  await flush();
  expect(render().find((n) => n.type === "TextInput")?.props.value).toBe("issue");
  expect(action(render(), "Anonymous report").props.disabled).toBe(false);
  expect(render().some((n) => n.props.children === "Try again")).toBe(true);
});

test("dismissal invalidates a pending response and hidden state clears drafts", async () => {
  let resolve!: () => void;
  h.send.mockReturnValue(
    new Promise<void>((done) => {
      resolve = done;
    }),
  );
  enter("old");
  press(action(render(), "Anonymous report"));
  const tree = render();
  (tree[0]!.props.onRequestClose as () => void)();
  render(false);
  h.effect?.();
  enter("new");
  resolve();
  await flush();
  expect(render().some((n) => n.props.children === "Report sent. Thank you!")).toBe(false);
  expect(render().find((n) => n.type === "TextInput")?.props.value).toBe("new");
});
