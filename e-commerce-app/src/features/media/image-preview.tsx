
import { Image, StyleSheet, Text, View } from 'react-native';

type ImagePreviewProps = {
  uri: string | null;
  placeholderText: string;
  accessibilityLabel: string;
};

export function ImagePreview({
  uri,
  placeholderText,
  accessibilityLabel,
}: ImagePreviewProps) {
  if (!uri) {
    return (
      <View style={styles.placeholder}>
        <Text style={styles.placeholderText}>{placeholderText}</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={styles.image}
      resizeMode="cover"
      accessibilityLabel={accessibilityLabel}
    />
  );
}

const styles = StyleSheet.create({
  placeholder: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#E8EAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: { color: '#315B43', fontSize: 28, fontWeight: '800' },
  image: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#E8EAE5',
  },
});
