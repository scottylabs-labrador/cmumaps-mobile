import { Search, X } from "lucide-react-native";
import { Pressable, TextInput, View } from "react-native";
import { theme } from "@/theme";

interface SearchBarProps {
  value: string;
  focused: boolean;
  onFocus: () => void;
  onBlur: () => void;
  onChangeText: (value: string) => void;
  onClear: () => void;
  clearAccessibilityLabel?: string;
}

/** Map search pill: leading icon, field, optional clear. Matches Figma Search bar. */
export const SearchBar = ({
  value,
  focused,
  onFocus,
  onBlur,
  onChangeText,
  onClear,
  clearAccessibilityLabel = "Clear search",
}: SearchBarProps) => (
  <View className="shadow-map-search h-[48px] flex-row items-center rounded-[100px] bg-paper pl-[16px] pr-[14px]">
    <View className="mr-[10px]">
      <Search strokeWidth={2} size={19} color={theme.muted} />
    </View>
    <TextInput
      value={value}
      placeholder="Search..."
      placeholderTextColor={theme.subtle}
      className="font-sans flex-1 py-[10px] text-[16px] text-ink"
      onFocus={onFocus}
      onBlur={onBlur}
      onChangeText={onChangeText}
    />
    {focused || value.length > 0 ? (
      <Pressable
        accessibilityLabel={clearAccessibilityLabel}
        onPress={onClear}
        hitSlop={8}
        className="h-[28px] w-[28px] items-center justify-center"
      >
        <X strokeWidth={2} size={18} color={theme.muted} />
      </Pressable>
    ) : null}
  </View>
);
