declare module '@privacyresearch/libsignal-protocol-typescript/lib/msrcrypto' {
  const msrcrypto: {
    subtle: SubtleCrypto;
    getRandomValues<T extends ArrayBufferView>(array: T): T;
    initPrng?(entropyData: Uint8Array): void;
  };

  export default msrcrypto;
}
