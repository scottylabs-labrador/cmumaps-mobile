import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { Linking, Modal, Platform, Pressable, Text, TextInput } from "react-native";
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

const buildBody = (message: string, context: ReportContext) => {
  const appVersion = Constants.expoConfig?.version ?? "unknown";
  return [
    message.trim(),
    "",
    "---",
    `Path: ${context.path}`,
    `App: ${appVersion}`,
    `Platform: ${Platform.OS} ${String(Platform.Version)}`,
  ].join("\n");
};

export const ReportSheet = ({ visible, context, onDismiss }: Props) => {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setMessage("");
      setError(null);
      setBusy(false);
    }
  }, [visible]);

  const submit = () => {
    const trimmed = message.trim();
    if (trimmed.length === 0 || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const subject = encodeURIComponent("CMU Maps report");
    const body = encodeURIComponent(buildBody(trimmed, context));
    const url = `mailto:${reportEmail}?subject=${subject}&body=${body}`;
    Linking.openURL(url)
      .then(() => {
        onDismiss();
      })
      .catch(() => {
        setError("Could not open Mail. Email ops+cmumaps@scottylabs.org instead.");
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable
        className="flex-1 items-center justify-center bg-[rgba(15,23,42,0.45)] p-[24px]"
        onPress={onDismiss}
      >
        <Pressable
          className="w-full max-w-[360px] rounded-[16px] bg-paper p-[16px]"
          onPress={(event) => event.stopPropagation()}
        >
          <Text className="text-[18px] font-bold text-ink">Report a Problem or Improvement</Text>
          <Text className="mt-[6px] text-muted">
            Please describe the problem you are experiencing or what you would like to see improved.
          </Text>
          <TextInput
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={5}
            textAlignVertical="top"
            editable={!busy}
            placeholder="What happened?"
            placeholderTextColor={theme.muted}
            className="mt-[12px] min-h-[120px] rounded-[12px] border-[1px] border-[#cbd5e1] px-[12px] py-[10px] text-[16px] text-ink"
          />
          {error ? <Text className="mt-[8px] text-danger">{error}</Text> : null}
          <Pressable
            disabled={busy || message.trim().length === 0}
            onPress={submit}
            className={
              busy || message.trim().length === 0
                ? "mt-[12px] self-start rounded-[16px] bg-green px-[14px] py-[8px] opacity-50"
                : "mt-[12px] self-start rounded-[16px] bg-green px-[14px] py-[8px]"
            }
          >
            <Text className="font-bold text-[#ffffff]">{busy ? "Reporting..." : "Report"}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
};
