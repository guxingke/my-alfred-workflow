import { output, error, type AlfredItem } from "./alfred";
import { fuzzyScore } from "./fuzzy";

const query = process.argv[2] ?? "";
const jenkinsUrl = process.env.JENKINS_URL ?? "";
const jenkinsUser = process.env.JENKINS_USER ?? "";
const jenkinsToken = process.env.JENKINS_TOKEN ?? "";

if (!jenkinsUrl) {
  error("请配置环境变量 JENKINS_URL");
  process.exit(0);
}

interface JenkinsJob {
  name: string;
  url: string;
  color: string;
  healthReport?: { description: string; score: number }[];
  lastBuild?: { number: number; result: string | null };
}

interface JenkinsResponse {
  jobs: JenkinsJob[];
}

async function fetchJobs(): Promise<JenkinsJob[]> {
  const apiUrl = `${jenkinsUrl.replace(/\/$/, "")}/api/json?tree=jobs[name,url,color,healthReport[description,score],lastBuild[number,result]]`;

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
      subtitle: health || job.url,
      arg: job.url,
      uid: job.name,
      icon: { path: icon },
    };
  });

  output(items);
} catch (e) {
  error(`Jenkins 请求失败: ${e instanceof Error ? e.message : e}`);
}
