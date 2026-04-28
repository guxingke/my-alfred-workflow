import { output, error, type AlfredItem } from "./alfred";
import { fuzzyScore } from "./fuzzy";

const query = process.argv[2] ?? "";
const jenkinsUrl = process.env.JENKINS_URL ?? "";
const jenkinsUser = process.env.JENKINS_USER ?? "";
const jenkinsToken = process.env.JENKINS_TOKEN ?? "";
const showParams = (process.env.JENKINS_SHOW_PARAMS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

if (!jenkinsUrl) {
  error("请配置环境变量 JENKINS_URL");
  process.exit(0);
}

interface JenkinsParameter {
  name: string;
  value: string | number | boolean | null;
}

interface JenkinsAction {
  parameters?: JenkinsParameter[];
}

interface JenkinsJob {
  name: string;
  url: string;
  color: string;
  healthReport?: { description: string; score: number }[];
  lastBuild?: {
    number: number;
    result: string | null;
    actions?: JenkinsAction[];
  };
}

interface JenkinsResponse {
  jobs: JenkinsJob[];
}

async function fetchJobs(): Promise<JenkinsJob[]> {
  const lastBuildTree = showParams.length
    ? "lastBuild[number,result,actions[parameters[name,value]]]"
    : "lastBuild[number,result]";
  const apiUrl = `${jenkinsUrl.replace(/\/$/, "")}/api/json?tree=jobs[name,url,color,healthReport[description,score],${lastBuildTree}]`;

  const headers: Record<string, string> = {};
  if (jenkinsUser && jenkinsToken) {
    headers["Authorization"] =
      "Basic " + btoa(`${jenkinsUser}:${jenkinsToken}`);
  }

  const resp = await fetch(apiUrl, { headers });
  if (!resp.ok) {
    throw new Error(`Jenkins API ${resp.status}`);
  }
  const data = (await resp.json()) as JenkinsResponse;
  return data.jobs ?? [];
}

try {
  const jobs = await fetchJobs();

  const scored = jobs
    .map((job) => ({ ...job, score: query ? fuzzyScore(query, job.name) : 1 }))
    .filter((j) => j.score > 0)
    .sort((a, b) => b.score - a.score);

  const items: AlfredItem[] = scored.map((job) => {
    const build = job.lastBuild;
    const buildInfo = build ? ` [#${build.number} - ${build.result ?? "RUNNING"}]` : "";
    const health = job.healthReport?.[0]?.description ?? "";

    let paramInfo = "";
    if (showParams.length && build?.actions) {
      const params = build.actions.find((a) => a.parameters)?.parameters ?? [];
      const paramMap = new Map(params.map((p) => [p.name, p.value]));
      const parts = showParams
        .filter((n) => paramMap.has(n))
        .map((n) => `${n}=${paramMap.get(n)}`);
      if (parts.length) paramInfo = parts.join(" · ");
    }
    const subtitle = paramInfo
      ? (health ? `${paramInfo} · ${health}` : paramInfo)
      : (health || job.url);

    const result = build?.result;
    const iconMap: Record<string, string> = {
      SUCCESS: "ci-success.png",
      FAILURE: "ci-failure.png",
      ABORTED: "ci-failure.png",
      UNSTABLE: "ci-failure.png",
    };
    const icon = result ? (iconMap[result] ?? "ci-unknown.png") : (build ? "ci-running.png" : "ci-unknown.png");

    return {
      title: `${job.name}${buildInfo}`,
      subtitle,
      arg: job.url,
      uid: job.name,
      icon: { path: icon },
    };
  });

  output(items);
} catch (e) {
  error(`Jenkins 请求失败: ${e instanceof Error ? e.message : e}`);
}
