/** Retry optimistic writes against the latest document, including concurrent first creation. */
export async function mergeWithRetry<T>(write: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await write(); }
    catch (error: any) {
      if (attempt >= 20 || (error.name !== 'VersionError' && error.code !== 11000)) throw error;
    }
  }
}
