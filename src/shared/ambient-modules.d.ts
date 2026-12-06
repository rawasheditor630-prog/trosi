declare module 'bmp-js' {
  export interface BmpImageData {
    data: Buffer;
    width: number;
    height: number;
  }
  const bmp: {
    decode(buffer: Buffer): BmpImageData;
    encode(imageData: BmpImageData): BmpImageData;
  };
  export default bmp;
}

declare module 'wawoff2' {
  const wawoff2: {
    compress(src: Buffer | Uint8Array): Promise<Uint8Array>;
    decompress(src: Buffer | Uint8Array): Promise<Uint8Array>;
  };
  export default wawoff2;
}

declare module 'assimpjs' {
  export interface AssimpExportedFile {
    GetPath(): string;
    GetContent(): Uint8Array;
  }
  export interface AssimpResult {
    IsSuccess(): boolean;
    GetErrorCode(): string;
    FileCount(): number;
    GetFile(index: number): AssimpExportedFile;
  }
  export interface AssimpFileList {
    AddFile(name: string, content: Uint8Array): void;
  }
  export interface AssimpModule {
    FileList: new () => AssimpFileList;
    ConvertFileList(fileList: AssimpFileList, format: string): AssimpResult;
  }
  export default function assimpjs(): Promise<AssimpModule>;
}
