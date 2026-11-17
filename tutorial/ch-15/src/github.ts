/** The few GitHub calls the worker makes. `baseUrl` is the API root, real or fake. */
export interface GitHubClient {
  comment(issue: number, body: string): Promise<void>;
  openPullRequest(pull: { title: string; body: string; files: Array<{ path: string; content: string }> }): Promise<number>;
}

export const BOT = 'coding-agent[bot]';

export function createGitHubClient(baseUrl: string, repo = 'acme/shop'): GitHubClient {
  async function post(path: string, body: unknown): Promise<Record<string, unknown>> {
    const response = await fetch(`${baseUrl}/repos/${repo}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for POST ${path}`);
    return (await response.json()) as Record<string, unknown>;
  }

  return {
    comment: async (issue, body) => {
      await post(`/issues/${issue}/comments`, { body, author: BOT });
    },
    openPullRequest: async (pull) => Number((await post('/pulls', pull)).number),
  };
}
