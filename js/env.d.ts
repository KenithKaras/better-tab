declare var chrome: any;

interface Window {
  showDirectoryPicker?: (options?: any) => Promise<any>;
}
