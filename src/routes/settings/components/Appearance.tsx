import { useTheme } from "@sixthshift/design-system/hooks";
import { ToggleGroup } from "@sixthshift/design-system/toggle-group";
import { DataCard, Row, Section } from "../../../components/shell/Section";
import { STACK_CHOICES } from "../../../components/ui/narrow";

const OPTIONS = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

/**
 * Settings › Appearance. The design system's theme store writes the choice to
 * localStorage under `theme` as JSON, which is exactly what root.tsx's
 * first-paint script reads, and repaints `<html data-theme>` at once.
 */
export function Appearance() {
  const { theme, setTheme } = useTheme();
  return (
    <Section title="Appearance">
      <DataCard>
        <Row label="Theme" description="System follows this device's light or dark setting.">
          <ToggleGroup
            type="single"
            appearance="segmented"
            variant="outline"
            size="lg"
            aria-label="Theme"
            options={OPTIONS}
            value={theme}
            onValueChange={(value) => (value === "system" || value === "light" || value === "dark") && setTheme(value)}
            className={`[&>*]:h-11 [&>*]:px-4 ${STACK_CHOICES}`}
          />
        </Row>
      </DataCard>
    </Section>
  );
}
