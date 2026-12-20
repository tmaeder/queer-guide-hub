export async function withTypesenseSyncStep<T>(step: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof Error && error.name === "TimeoutError") {
			const timeout = new Error(`Typesense sync timeout: ${step}`, { cause: error });
			timeout.name = "TimeoutError";
			throw timeout;
		}
		throw error;
	}
}
