import { Pressable, ScrollView } from "react-native";

import { Text } from "@/components/ui/Text";
import { cn } from "@/lib/utils";

export interface ChipOption<T extends string> {
  value: T;
  label: string;
}

/** One row of choices where exactly one is on: sort orders, a category's sections, a shop's sides. */
export function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: ChipOption<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} contentContainerClassName="gap-stack px-item" keyboardShouldPersistTaps="handled">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            className={cn("min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-inset active:opacity-70", selected ? "bg-primary" : "border-hairline border-border bg-card")}
          >
            <Text className={cn("text-[14px] leading-[18px]", selected ? "font-ui-bold text-primary-foreground" : "font-ui-medium text-foreground")}>{option.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
