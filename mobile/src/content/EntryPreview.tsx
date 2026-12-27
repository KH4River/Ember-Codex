import { StyleSheet, Text, View } from 'react-native';

import type { EntryPreview as Preview } from '../../../shared/authoring/preview';
import { useAppearance } from '../ui/appearance';

/** An entry as a reader sees it. */
export function EntryPreview({ preview }: { preview: Preview }) {
  const { palette } = useAppearance();
  const ink = { color: palette.text };
  const muted = { color: palette.muted };
  return (
    <View style={styles.preview}>
      {preview.tags !== '' && <Text style={muted}>{preview.tags}</Text>}
      {preview.rows.map(({ label, value }) => (
        <Text key={label} style={ink}>
          <Text style={muted}>{label}: </Text>
          {value}
        </Text>
      ))}
      {preview.text !== '' && <Text style={ink}>{preview.text}</Text>}
      {preview.parts.map(({ title, lines }) => (
        <View key={title}>
          <Text style={[styles.part, { color: palette.primary }]}>{title}</Text>
          {lines.map((line, index) => (
            <Text key={index} style={ink}>
              {line}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { gap: 6 },
  part: { fontWeight: '500', paddingTop: 4 },
});
