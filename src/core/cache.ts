type CacheEntry = {
  value: string;
  timestamp: number;
};

export class CachedS3Content {
  private cache: Map<string, CacheEntry> = new Map();
  private maxSize: number;
  private defaultTtlSeconds: number;

  constructor(maxSize = 50, defaultTtlSeconds = 300) {
    this.maxSize = maxSize;
    this.defaultTtlSeconds = defaultTtlSeconds;
  }

  private isExpired(entry: CacheEntry, ttlSeconds: number): boolean {
    const ageSeconds = (Date.now() - entry.timestamp) / 1000;
    return ageSeconds >= ttlSeconds;
  }

  private pruneExpired(ttlSeconds: number): void {
    for (const [key, entry] of this.cache.entries()) {
      if (this.isExpired(entry, ttlSeconds)) {
        this.cache.delete(key);
      }
    }
  }

  get(bucket: string, key: string, ttlSeconds = this.defaultTtlSeconds): string | null {
    const cacheKey = `${bucket}:${key}`;
    const entry = this.cache.get(cacheKey);
    if (!entry) {
      return null;
    }

    if (this.isExpired(entry, ttlSeconds)) {
      this.cache.delete(cacheKey);
      return null;
    }

    this.cache.delete(cacheKey);
    this.cache.set(cacheKey, { value: entry.value, timestamp: Date.now() });
    return entry.value;
  }

  set(bucket: string, key: string, content: string): void {
    const cacheKey = `${bucket}:${key}`;

    this.pruneExpired(this.defaultTtlSeconds);

    if (this.cache.has(cacheKey)) {
      this.cache.delete(cacheKey);
    }

    this.cache.set(cacheKey, { value: content, timestamp: Date.now() });

    while (this.cache.size > this.maxSize) {
      const oldestKey = this.cache.keys().next().value as string | undefined;
      if (!oldestKey) {
        break;
      }
      this.cache.delete(oldestKey);
    }
  }
}
