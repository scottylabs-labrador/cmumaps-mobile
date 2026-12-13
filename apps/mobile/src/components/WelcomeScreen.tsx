import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { signIn, signInWithPassword } from "@/auth/client";
import { env } from "@/env";
import { theme } from "@/theme";

export const WelcomeScreen = ({
  returnPath,
  onAuthenticated,
}: {
  returnPath: string;
  onAuthenticated: () => Promise<void>;
}) => {
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const capability = useQuery({
    queryKey: ["auth-capabilities"],
    queryFn: async () => {
      const response = await fetch(`${env.serverUrl}/auth-capabilities`);
      if (!response.ok) throw new Error("Unable to load sign-in options.");
      return (await response.json()) as { passwordSignInEnabled: boolean };
    },
    staleTime: 0,
  });

  const submit = async (review: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const result = review ? await signInWithPassword(password) : await signIn(returnPath);
      if (result.error) {
        setError(
          review
            ? "Sign-in failed. Check the review password."
            : "CMU sign-in failed. Please try again.",
        );
        return;
      }
      setPassword("");
      await onAuthenticated();
    } catch {
      setError("Unable to connect. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-paper">
      <KeyboardAvoidingView
        className="flex-1 bg-paper"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerClassName="grow items-center justify-center p-[28px]"
          keyboardShouldPersistTaps="handled"
        >
          <View className="w-full max-w-[400px] gap-[16px]">
            <View className="mb-[8px] flex-row items-center gap-[14px]">
              <Image
                source={require("../../assets/icon.png")}
                className="h-[64px] w-[64px] rounded-[14px]"
              />
              <Text className="text-[32px] font-inter-bold text-ink">CMU Maps</Text>
            </View>
            <Text className="font-sans text-[16px] leading-[24px] text-muted">
              CMU Maps is made with ❤️ by{" "}
              <Text
                accessibilityRole="link"
                className="text-brand underline"
                onPress={() => {
                  WebBrowser.openBrowserAsync("https://www.scottylabs.org/").catch(() =>
                    setError("Unable to open the ScottyLabs website."),
                  );
                }}
              >
                ScottyLabs
              </Text>
              .
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              className="items-center rounded-[14px] bg-brand p-[16px]"
              onPress={() => void submit(false)}
            >
              <Text className="text-[16px] font-inter-semibold text-paper">Sign in with CMU</Text>
            </Pressable>
            {capability.data?.passwordSignInEnabled && (
              <>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  className="items-center rounded-[14px] bg-brand p-[16px]"
                  onPress={() => setPasswordOpen(!passwordOpen)}
                >
                  <Text className="text-[16px] font-inter-semibold text-paper">
                    App Review Sign-In
                  </Text>
                </Pressable>
                {passwordOpen && (
                  <>
                    <TextInput
                      accessibilityLabel="App Review password"
                      placeholder="Review password"
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={password}
                      onChangeText={setPassword}
                      editable={!busy}
                      className="font-sans rounded-[12px] border-[1px] border-line p-[14px] text-ink"
                      onSubmitEditing={() => {
                        if (password && !busy) void submit(true);
                      }}
                    />
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy || !password}
                      className="items-center rounded-[14px] bg-brand p-[16px]"
                      onPress={() => void submit(true)}
                    >
                      <Text className="text-[16px] font-inter-semibold text-paper">Sign in</Text>
                    </Pressable>
                  </>
                )}
              </>
            )}
            {capability.isError && (
              <Pressable accessibilityRole="button" onPress={() => void capability.refetch()}>
                <Text className="font-sans text-[16px] leading-[24px] text-muted">
                  Unable to load review sign-in. Tap to retry.
                </Text>
              </Pressable>
            )}
            {busy && <ActivityIndicator accessibilityLabel="Signing in" color={theme.brand} />}
            {error && (
              <Text
                accessibilityRole="alert"
                className="font-sans text-[14px] leading-[20px] text-danger"
              >
                {error}
              </Text>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
