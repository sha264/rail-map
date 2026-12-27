declare module "mapshaper" {
  const mapshaper: {
    applyCommands(commands: string, input: Record<string, string>): Promise<Record<string, Uint8Array>>;
  };
  export default mapshaper;
}
declare module "vt-pbf" {
  const vtpbf: { fromGeojsonVt(layers: Record<string, unknown>, options?: { version?: number }): Uint8Array };
  export default vtpbf;
}
