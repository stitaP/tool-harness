export declare function startFinetuneDashboard(runDir: string, port?: number, host?: string): Promise<{
    url: string;
    close: () => void;
}>;
