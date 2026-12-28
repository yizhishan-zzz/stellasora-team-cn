export interface LocalApi { middleware(req: any, res: any, next: () => void): Promise<void> | void; db: unknown; dataDir: string; dbFile: string }
export const MAX_IMAGE_BYTES: number
export function createLocalApi(options: { projectRoot: string; sharedRoot: string; dataDir?: string }): LocalApi
