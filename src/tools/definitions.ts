import type { ToolDefinition } from "./types";

/**
 * Client-side tools for the agent loop (OpenAI / xAI function-calling format).
 */
export const GROKCODE_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "Read a file from the workspace. Prefer workspace-relative paths. Use offset/limit for large files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Workspace-relative or absolute path inside the workspace.",
          },
          offset: {
            type: "integer",
            description: "1-based start line (optional).",
          },
          limit: {
            type: "integer",
            description: "Max number of lines to return (optional).",
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a file with full contents. Paths must stay inside the workspace.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Workspace-relative or absolute path inside the workspace.",
          },
          content: {
            type: "string",
            description: "Full new file contents.",
          },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "str_replace",
      description:
        "Replace an exact unique occurrence of old_string with new_string in a file. old_string must match exactly once.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "File path inside the workspace.",
          },
          old_string: {
            type: "string",
            description: "Exact text to find (must be unique in the file).",
          },
          new_string: {
            type: "string",
            description: "Replacement text.",
          },
        },
        required: ["path", "old_string", "new_string"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description:
        "Search file contents with a regex (ripgrep-style). Returns matching lines with paths.",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description: "Regular expression pattern.",
          },
          path: {
            type: "string",
            description: "Optional subdirectory or file to search (default: workspace root).",
          },
          glob: {
            type: "string",
            description: 'Optional glob filter, e.g. "*.ts" or "src/**/*.tsx".',
          },
          case_insensitive: {
            type: "boolean",
            description: "Case-insensitive search.",
          },
          max_matches: {
            type: "integer",
            description: "Max matches to return (default 50, max 200).",
          },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_terminal",
      description:
        "Run a shell command in the workspace root (or given cwd under workspace). Prefer non-interactive commands. Disabled if terminal tools are off in settings.",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            description: "Shell command to run.",
          },
          cwd: {
            type: "string",
            description: "Optional working directory relative to workspace root.",
          },
          timeout_ms: {
            type: "integer",
            description: "Timeout in ms (default 30000, max 120000).",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List files and directories at a workspace path.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Directory path (default: workspace root).",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_diagnostics",
      description:
        "Get VS Code language diagnostics (errors, warnings) for a file or the whole workspace. Use this before fixing compile/lint issues.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description:
              "Optional file or folder path. Omit to scan the whole workspace.",
          },
          severity: {
            type: "string",
            enum: ["all", "error", "warning"],
            description:
              "Filter: all (default), error only, or warning+error.",
          },
          max: {
            type: "integer",
            description: "Max diagnostics to return (default 80, max 200).",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_status",
      description:
        "Show git branch and porcelain status of the workspace repo. Prefer this over run_terminal git status.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_diff",
      description:
        "Show git diff (unstaged by default, or staged). Optional path filter. Prefer over run_terminal git diff.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Optional file or directory to diff.",
          },
          staged: {
            type: "boolean",
            description: "If true, show staged (cached) diff.",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_log",
      description: "Show recent git commits (oneline). Optional path filter.",
      parameters: {
        type: "object",
        properties: {
          max: {
            type: "integer",
            description: "Number of commits (default 15, max 50).",
          },
          path: {
            type: "string",
            description: "Optional path to filter history.",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_commit",
      description:
        "Create a git commit with the given message for already-staged files. Requires user confirmation. Does not auto-stage; use run_terminal `git add` first if needed.",
      parameters: {
        type: "object",
        properties: {
          message: {
            type: "string",
            description: "Commit message.",
          },
        },
        required: ["message"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description:
        "Search the public internet for up-to-date information (docs, errors, APIs, news). Returns titles, URLs, and snippets. Prefer this over guessing about external libraries. Follow up with web_fetch for full page text.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query (be specific: library name + topic).",
          },
          max_results: {
            type: "integer",
            description: "Max results to return (default 8, max 15).",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description:
        "Fetch a public http(s) URL and return extracted text (HTML stripped). Use after web_search to read docs or articles. Private/local addresses are blocked.",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "Full http(s) URL to fetch.",
          },
          max_chars: {
            type: "integer",
            description:
              "Max characters of extracted text (default 16000, max 60000).",
          },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_plan",
      description:
        "Write or replace the session plan.md (Plan mode only). This is the only file you may write while Plan mode is active. Use markdown with Context, Approach, Critical files, Reuse, and Verification sections.",
      parameters: {
        type: "object",
        properties: {
          content: {
            type: "string",
            description: "Full markdown plan content.",
          },
        },
        required: ["content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "exit_plan_mode",
      description:
        "Finish planning and present the plan for user approval (Approve / Request changes / Quit). Call after update_plan. Plan mode stays on until the user approves or quits.",
      parameters: {
        type: "object",
        properties: {
          summary: {
            type: "string",
            description: "Short one-line summary of the plan for the user.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ask_user_question",
      description:
        "Ask the user a clarifying question with optional multiple-choice options. Use when the task is ambiguous and the answer changes the approach. Blocks until the user responds.",
      parameters: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "Clear question for the user.",
          },
          options: {
            type: "array",
            description:
              "Optional choices. Prefer 2–6 short labels. User can still pick Other / free text.",
            items: {
              type: "object",
              properties: {
                id: {
                  type: "string",
                  description: "Stable id returned when selected.",
                },
                label: {
                  type: "string",
                  description: "Button label shown to the user.",
                },
              },
              required: ["id", "label"],
            },
          },
          allow_free_text: {
            type: "boolean",
            description:
              "Allow free-text answer (default true). When false, user must pick an option.",
          },
        },
        required: ["question"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "spawn_subagent",
      description:
        "Delegate a task to an independent subagent with its own context window. Types: general-purpose | explore | plan | review. Prefer background=true for parallel work; then wait_subagents or get_subagent_output. Use spawn_subagents for multiple tasks at once.",
      parameters: {
        type: "object",
        properties: {
          prompt: {
            type: "string",
            description: "Full task instructions for the subagent.",
          },
          description: {
            type: "string",
            description: "Short 3–5 word label for UI/status.",
          },
          subagent_type: {
            type: "string",
            description:
              "Agent type: general-purpose | explore | plan | review | custom from .grok/agents/",
          },
          background: {
            type: "boolean",
            description:
              "If true, return immediately with subagent id; poll with get_subagent_output or wait_subagents.",
          },
          capability_mode: {
            type: "string",
            description:
              "Optional tool filter: read-only | read-write | execute | all",
          },
          isolation: {
            type: "string",
            description:
              "none (default, shared workspace) | worktree (isolated git worktree)",
          },
          resume_from: {
            type: "string",
            description:
              "Continue from a completed subagent id (inherits prior result).",
          },
          persona: {
            type: "string",
            description:
              "Optional persona overlay: concise | researcher | reviewer | custom from .grok/personas/",
          },
          model: {
            type: "string",
            description: "Optional model override for this subagent.",
          },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "spawn_subagents",
      description:
        "Start up to 8 subagents in parallel (all background). Best for independent research/review tracks. Then call wait_subagents with the returned ids.",
      parameters: {
        type: "object",
        properties: {
          tasks: {
            type: "array",
            description: "List of subagent tasks (1–8).",
            items: {
              type: "object",
              properties: {
                prompt: {
                  type: "string",
                  description: "Full task instructions.",
                },
                description: {
                  type: "string",
                  description: "Short label.",
                },
                subagent_type: {
                  type: "string",
                  description: "general-purpose | explore | plan | review | …",
                },
                capability_mode: {
                  type: "string",
                  description: "read-only | read-write | execute | all",
                },
                isolation: {
                  type: "string",
                  description: "none | worktree",
                },
                persona: { type: "string" },
                model: { type: "string" },
              },
              required: ["prompt"],
            },
          },
        },
        required: ["tasks"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_subagent_output",
      description:
        "Get status/result of a subagent. While running, returns live partial output + last tool. Optionally wait up to wait_ms for completion.",
      parameters: {
        type: "object",
        properties: {
          subagent_id: {
            type: "string",
            description: "Id returned by spawn_subagent.",
          },
          wait_ms: {
            type: "integer",
            description:
              "Max milliseconds to wait for completion (0 = status/live only, default 0, max 120000).",
          },
        },
        required: ["subagent_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "wait_subagents",
      description:
        "Block until listed subagents finish (or all running in this session if ids omitted). Returns combined outputs. Prefer after spawn_subagents.",
      parameters: {
        type: "object",
        properties: {
          subagent_ids: {
            type: "array",
            items: { type: "string" },
            description:
              "Ids to wait for. Omit to wait for all running session subagents.",
          },
          wait_ms: {
            type: "integer",
            description:
              "Max wait milliseconds (default 60000, max 180000).",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cancel_subagent",
      description:
        "Cancel a running/queued subagent by id without stopping the parent agent.",
      parameters: {
        type: "object",
        properties: {
          subagent_id: {
            type: "string",
            description: "Id to cancel.",
          },
        },
        required: ["subagent_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_subagents",
      description:
        "List subagents for this session (id, type, status, steps, description).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "subagent_scratchpad",
      description:
        "Shared session notes for parent + subagents (Teams-lite coordination). Use to leave findings for siblings/parent without peer messaging. Actions: read | write | append | clear.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            description: "read | write | append | clear (default read).",
          },
          content: {
            type: "string",
            description: "Text for write/append.",
          },
          author: {
            type: "string",
            description: "Label for append header (default agent).",
          },
        },
      },
    },
  },
];
