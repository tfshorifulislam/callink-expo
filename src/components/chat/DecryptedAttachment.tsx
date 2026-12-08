import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { useTheme } from '@/hooks/use-theme';
import { resolveAttachmentUrl } from '@/services/api/messages.api';
import { decryptAttachmentToFile } from '@/services/e2ee/mediaCache';
import type { Message } from '@/types/chat';

export function DecryptedAttachment({ message }: { message: Message }) {
  const theme = useTheme();
  const [decryptedUri, setDecryptedUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const encryptedMedia = message.encryptedMedia ?? null;
  const attachment = message.attachment ?? null;
  const remoteUrl = resolveAttachmentUrl(attachment?.url);
  const localPreviewUrl = message.localPreviewUrl ?? null;

  const mimeType = encryptedMedia?.mimeType || attachment?.mimeType || '';
  const fileName = encryptedMedia?.fileName || attachment?.fileName || 'Attachment';
  const byteSize = encryptedMedia?.byteSize ?? attachment?.byteSize ?? 0;
  const isImage = mimeType.startsWith('image/');

  const shouldDecrypt = Boolean(
    encryptedMedia && remoteUrl && !(localPreviewUrl && isImage)
  );
  const decrypting =
    shouldDecrypt && !decryptedUri && !error;

  useEffect(() => {
    if (!encryptedMedia || !remoteUrl || (localPreviewUrl && isImage)) return;

    let active = true;

    decryptAttachmentToFile(message.id, remoteUrl, encryptedMedia)
      .then((uri) => {
        if (active) {
          setError(null);
          setDecryptedUri(uri);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to decrypt attachment'
          );
        }
      });

    return () => {
      active = false;
    };
  }, [encryptedMedia, isImage, localPreviewUrl, message.id, remoteUrl]);

  if (message.decryptionError) {
    return <StatusChip error={message.decryptionError} />;
  }

  if (encryptedMedia && !remoteUrl) {
    return <StatusChip error="Missing attachment URL" />;
  }

  if (decrypting) {
    return <StatusChip loading label="Decrypting attachment..." />;
  }

  if (error) {
    return <StatusChip error={error} />;
  }

  const imageUri =
    localPreviewUrl ?? decryptedUri ?? (!encryptedMedia ? remoteUrl : null);

  if (isImage && imageUri) {
    return (
      <Image
        source={{ uri: imageUri }}
        style={styles.image}
        contentFit="cover"
      />
    );
  }

  if (message.isEncrypted && !encryptedMedia && !message.decryptionError) {
    return <StatusChip label="Encrypted attachment" />;
  }

  return (
    <View
      style={[
        styles.fileChip,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
        },
      ]}>
      <SymbolView
        name={{ ios: 'doc.fill', android: 'description', web: 'description' }}
        size={18}
        tintColor={Brand.colors.primaryRing}
      />
      <View style={styles.fileMeta}>
        <Text
          numberOfLines={1}
          style={[styles.fileName, { color: theme.text }]}>
          {fileName}
        </Text>
        <Text style={[styles.fileSize, { color: theme.textSecondary }]}>
          {Math.max(1, Math.round(byteSize / 1024))} KB
        </Text>
      </View>
    </View>
  );
}

function StatusChip({
  label,
  error,
  loading = false,
}: {
  label?: string;
  error?: string;
  loading?: boolean;
}) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.statusChip,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: error ? theme.error : theme.border,
        },
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={Brand.colors.primaryRing} />
      ) : (
        <SymbolView
          name={{
            ios: error ? 'exclamationmark.triangle.fill' : 'lock.fill',
            android: error ? 'warning' : 'lock',
            web: error ? 'warning' : 'lock',
          }}
          size={14}
          tintColor={error ? theme.error : Brand.colors.primaryRing}
        />
      )}
      <Text
        numberOfLines={2}
        style={[
          styles.statusText,
          { color: error ? theme.error : theme.textSecondary },
        ]}>
        {error ?? label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  image: {
    borderRadius: 12,
    height: 190,
    marginBottom: 4,
    width: 220,
  },
  fileChip: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
    minWidth: 160,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  fileMeta: { flex: 1 },
  fileName: { fontSize: 13, fontWeight: '600' },
  fileSize: { fontSize: 11 },
  statusChip: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  statusText: { flex: 1, fontSize: 12 },
});
