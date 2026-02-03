export class CachedS3Content {
  private cache: Map<string, string> = new Map();
  private timestamps: Map<string, number> = new Map();
  private maxSize: number;

  constructor(maxSize = 50) {
    this.maxSize = maxSize;
  }

  get(bucket: string, key: string, ttlSeconds = 300): string | null {
    const cacheKey = `${bucket}:${key}`;
    if (!this.cache.has(cacheKey)) {
      return null;
    }

    const timestamp = this.timestamps.get(cacheKey) || 0;
    const ageSeconds = (Date.now() - timestamp) / 1000;
    if (ageSeconds < ttlSeconds) {
      return this.cache.get(cacheKey) || null;
    }

    this.cache.delete(cacheKey);
    this.timestamps.delete(cacheKey);
    return null;
  }

  set(bucket: string, key: string, content: string): void {
    const cacheKey = `${bucket}:${key}`;

    if (this.cache.size >= this.maxSize) {
      let oldestKey: string | null = null;
      let oldestTime = Number.POSITIVE_INFINITY;
      for (const [keyEntry, time] of this.timestamps.entries()) {
        if (time < oldestTime) {
          oldestTime = time;
          oldestKey = keyEntry;
        }
      }
      if (oldestKey) {
        this.cache.delete(oldestKey);
        this.timestamps.delete(oldestKey);
      }
    }

    this.cache.set(cacheKey, content);
    this.timestamps.set(cacheKey, Date.now());
  }
}
