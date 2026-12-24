import { ChevronLeft, Search, X } from "lucide-react-native";
import { Pressable, TextInput, View } from "react-native";
import { theme } from "@/theme";

interface SearchBarProps {
  value: string;
  focused: boolean;
  /** When true, show the back chevron even if the field is not focused (e.g. Printer Scope). */
  showBack?: boolean;
  onFocus: () => void;
  onBlur: () => void;
  onChangeText: (value: string) => void;
  onClear: () => void;
  onBack: () => void;
  clearAccessibilityLabel?: string;
  placeholder?: string;
  onSubmit?: () => void;
}

/** Map search pill: leading icon, field, optional clear. Matches Figma Search bar. */
export const SearchBar = ({
  value,
  focused,
  showBack = false,
  onFocus,
  onBlur,
  onChangeText,
  onClear,
  onBack,
  clearAccessibilityLabel = "Clear search",
  placeholder = "Search...",
  onSubmit,
}: SearchBarProps) => (
  <View className="shadow-map-search h-[48px] flex-row items-center rounded-[100px] bg-paper pl-[16px] pr-[14px]">
    {focused || showBack ? (
      <Pressable
        accessibilityLabel="Back"
        // onPressIn so Back runs before TextInput blur unmounts this control.
        onPressIn={onBack}
        hitSlop={8}
        className="mr-[10px] h-[19px] w-[19px] items-center justify-center"
      >
        <ChevronLeft strokeWidth={2} size={19} color={theme.muted} />
      </Pressable>
    ) : (
      <View className="mr-[10px] h-[19px] w-[19px] items-center justify-center">
        <Search strokeWidth={2} size={19} color={theme.muted} />
      </View>
    )}
    <TextInput
      value={value}
      placeholder={placeholder}
      accessibilityLabel={placeholder}
      placeholderTextColor={theme.subtle}
      className="font-sans flex-1 py-[10px] text-[16px] text-ink"
      onFocus={onFocus}
      onBlur={onBlur}
      onChangeText={onChangeText}
      onSubmitEditing={onSubmit}
    />
    {value.length > 0 ? (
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
