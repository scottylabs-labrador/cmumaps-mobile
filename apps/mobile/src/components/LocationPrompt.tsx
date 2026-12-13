import { Modal, Pressable, Text, View } from "react-native";

interface LocationPromptProps {
  visible: boolean;
  onAllow: () => void;
  onDismiss: () => void;
}

export const LocationPrompt = ({ visible, onAllow, onDismiss }: LocationPromptProps) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
    <Pressable
      className="flex-1 items-center justify-center bg-[rgba(0,0,0,0.36)] p-[24px]"
      onPress={onDismiss}
    >
      <Pressable
        className="w-full max-w-[332px] rounded-[18px] bg-paper p-[20px] shadow-[0_8px_16px_#000000] [-rn-elevation:8] [-rn-shadow-opacity:0.18]"
        onPress={(event) => event.stopPropagation()}
      >
        <Text className="text-[21px] font-inter-semibold text-ink">Enable your location</Text>
        <Text className="font-sans mt-[10px] text-[14px] leading-[20px] text-muted">
          CMU Maps uses your location for your map position, nearby searches, and navigation
          directions.
        </Text>
        <View className="mt-[20px] flex-row gap-[10px]">
          <Pressable
            onPress={onAllow}
            className="flex-1 items-center rounded-[100px] bg-brand px-[14px] py-[11px]"
          >
            <Text className="text-[14px] font-inter-semibold text-[#ffffff]">Allow this time</Text>
          </Pressable>
          <Pressable
            onPress={onDismiss}
            className="flex-1 items-center rounded-[100px] bg-disabled px-[14px] py-[11px]"
          >
            <Text className="text-[14px] font-inter-semibold text-[#ffffff]">Don&apos;t allow</Text>
          </Pressable>
        </View>
      </Pressable>
    </Pressable>
  </Modal>
);
