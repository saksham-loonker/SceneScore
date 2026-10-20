// Compatibility entry point; npm run catalogue:coverage uses the same implementation.
process.argv[2] = "coverage";
await import("./catalogue.cjs");
