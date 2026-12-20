import { StyleSheet, Text } from 'react-native';

/** A Material Symbols Outlined glyph, drawn from the font's ligature of its
 *  name. Screen readers skip it; the control around it carries the label. */
export function Icon({ name, color, size = 24 }: { name: string; color: string; size?: number }) {
  return (
    <Text
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      allowFontScaling={false}
      style={[styles.glyph, { color, fontSize: size, lineHeight: size }]}
    >
      {name}
    </Text>
  );
}

const styles = StyleSheet.create({
  glyph: { fontFamily: 'MaterialSymbolsOutlined', includeFontPadding: false },
});
