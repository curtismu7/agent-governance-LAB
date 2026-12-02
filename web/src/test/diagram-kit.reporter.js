// Every full run collects the canonical module. Require all 24 applicable cases
// to pass and the absent optional Agent-run case to be exactly one skipped todo.
const file = "/src/diagram-kit/diagramKit.test.js";
const optional = "an explicit graph's edge id joins the run hop carried by the Topology canvas";
export default class DiagramKitReporter {
  onTestRunEnd(modules) {
    const tests = modules.filter((module) => module.moduleId.endsWith(file)).flatMap((module) => [...module.children.allTests()]);
    const todo = tests.filter((test) => test.name === optional && test.options.mode === "todo" && test.result().state === "skipped");
    const passed = tests.filter((test) => test.name !== optional && test.result().state === "passed");
    if (tests.length !== 25 || passed.length !== 24 || todo.length !== 1) {
      throw new Error(`Canonical diagram-kit: expected 24 passing cases and one Agent-run-only todo; observed ${passed.length} passed, ${todo.length} todo, ${tests.length} total`);
    }
  }
}
