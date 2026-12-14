import Constants from "expo-constants";
import { X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Modal, Platform, Pressable, Text, TextInput, View } from "react-native";
import { submitAnonymousReport, type ReportPayload } from "@/api/reports";
import { reportEmail } from "@/content/about";
import { theme } from "@/theme";

export interface ReportContext {
  path: string;
}

interface Props {
  visible: boolean;
  context: ReportContext;
  onDismiss: () => void;
}

export const buildReport = (message: string, context: ReportContext): ReportPayload => ({
  message: message.trim(),
  path: context.path,
  appVersion: Constants.expoConfig?.version ?? "unknown",
  platform: `${Platform.OS} ${String(Platform.Version)}`,
});

export const buildBody = (report: ReportPayload) => {
  return [
    report.message,
    "",
    "---",
    `Path: ${report.path}`,
    `App: ${report.appVersion}`,
    `Platform: ${report.platform}`,
  ].join("\n");
};

export const ReportSheet = ({ visible, context, onDismiss }: Props) => {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);

  const dismiss = () => {
    generation.current++;
    pending.current = false;
    onDismiss();
  };

  useEffect(() => {
    if (!visible) {
      setMessage("");
      setError(null);
      setBusy(false);
      setSent(false);
    }
    return () => {
      generation.current++;
      pending.current = false;
    };
  }, [visible]);

  const submit = async (action: "email" | "anonymous") => {
    const trimmed = message.trim();
    if (trimmed.length === 0 || pending.current || sent) {
      return;
    }
    setBusy(true);
    pending.current = true;
    const currentGeneration = generation.current;
    setError(null);
    try {
      const report = buildReport(trimmed, context);
      if (action === "email") {
        const subject = encodeURIComponent("CMU Maps report");
        const body = encodeURIComponent(buildBody(report));
        await Linking.openURL(`mailto:${reportEmail}?subject=${subject}&body=${body}`);
      } else {
        await submitAnonymousReport(report);
      }
      if (generation.current !== currentGeneration) return;
      if (action === "email") dismiss();
      else setSent(true);
    } catch (cause) {
      if (generation.current !== currentGeneration) return;
      setError(
        action === "email"
          ? "Could not open Mail. Email ops+cmumaps@scottylabs.org instead."
          : cause instanceof Error
            ? cause.message
            : "Could not send your report. Please try again.",
      );
    } finally {
      if (generation.current === currentGeneration) {
        pending.current = false;
        setBusy(false);
      }
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dismiss}>
      <Pressable
        className="flex-1 items-center justify-center bg-[rgba(15,23,42,0.45)] p-[24px]"
        onPress={dismiss}
      >
        <Pressable
          className="w-full max-w-[360px] rounded-[16px] bg-paper p-[16px]"
          onPress={(event) => event.stopPropagation()}
        >
          <View className="flex-row items-center gap-[8px]">
            <Text className="flex-1 text-[18px] font-inter-bold text-ink">
              Report Problem or Improvement
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close report"
              onPress={dismiss}
              hitSlop={8}
              className="h-[32px] w-[32px] items-center justify-center"
            >
              <X size={24} strokeWidth={2} color={theme.ink} />
            </Pressable>
          </View>
          <Text className="font-sans mt-[6px] text-muted">
            Please describe below the problem you are experiencing or what you would like improved.
            Reports will automatically include the app version, OS version, and app path.
          </Text>
          <TextInput
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={5}
            textAlignVertical="top"
            editable={!busy && !sent}
            maxLength={3000}
            placeholder="What happened?"
            placeholderTextColor={theme.muted}
            className="font-sans mt-[12px] min-h-[120px] rounded-[12px] border-[1px] border-[#cbd5e1] px-[12px] py-[10px] text-[16px] text-ink"
          />
          {sent ? (
            <Text accessibilityRole="alert" className="font-sans mt-[8px] text-green">
              Report sent. Thank you!
            </Text>
          ) : null}
          {error ? <Text className="font-sans mt-[8px] text-danger">{error}</Text> : null}
          <View className="mt-[12px] flex-row items-center gap-[8px]">
            <Pressable
              disabled={busy || sent || message.trim().length === 0}
              onPress={() => void submit("email")}
              className={
                busy || sent || message.trim().length === 0
                  ? "rounded-[16px] bg-green px-[14px] py-[8px] opacity-50"
                  : "rounded-[16px] bg-green px-[14px] py-[8px]"
              }
            >
              <Text className="font-inter-bold text-[#ffffff]">Email</Text>
            </Pressable>
            <Pressable
              disabled={busy || sent || message.trim().length === 0}
              onPress={() => void submit("anonymous")}
              className={`shrink rounded-[16px] bg-green px-[14px] py-[8px] ${busy || sent || message.trim().length === 0 ? "opacity-50" : ""}`}
            >
              <Text className="font-inter-bold text-[#ffffff]">
                {busy ? "Sending..." : "Anonymous report"}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};
