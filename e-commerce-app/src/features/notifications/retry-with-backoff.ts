export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  delaysMs: readonly number[],
  shouldRetry: () => boolean,
  wait: (delayMs: number) => Promise<void> = (delayMs) =>
    new Promise((resolve) => setTimeout(resolve, delayMs)),
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const delay = delaysMs[attempt];
      if (delay === undefined || !shouldRetry()) throw error;
      await wait(delay);
    }
  }
}
