<?php

namespace App\Services;

use App\Models\ApplicationDeployment;
use App\Models\ApplicationUpdateSetting;
use App\Services\StorefrontPageCache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

class ApplicationUpdateService
{
    private const LOCK_FILE = 'application-update.lock';

    private ?string $gitBinary = null;

    public function settings(): ApplicationUpdateSetting
    {
        return ApplicationUpdateSetting::query()->first() ?? ApplicationUpdateSetting::create([
            'enabled' => false,
            'provider' => 'github',
            'repository_type' => 'public',
            'repository_url' => config('application-update.repository_url'),
            'branch' => 'main',
            'remote_name' => 'origin',
            'authentication' => 'none',
        ]);
    }

    public function saveSecret(ApplicationUpdateSetting $settings, ?string $secret): void
    {
        $secret = trim((string) $secret);
        if ($secret === '') {
            return;
        }

        $settings->encrypted_secret = Crypt::encryptString($secret);
        $settings->secret_fingerprint = hash('sha256', $secret);
    }

    /**
     * Turn an existing cPanel upload into a Git-managed checkout without
     * replacing its working files. The remote branch is placed in Git's
     * index, so any differences remain visible as local changes for review.
     */
    public function initializeRepository(ApplicationUpdateSetting $settings): bool
    {
        $this->validateConfiguration($settings);

        if (is_dir(base_path('.git'))) {
            return false;
        }

        $gitDirectory = base_path('.git');
        $initialized = false;

        try {
            $this->gitOrFail(['init'], 'Unable to initialize Git in the application directory. Confirm that Git is installed and the directory is writable.');
            $initialized = true;
            $this->gitOrFail(['remote', 'add', $settings->remote_name, $settings->repository_url], 'Unable to configure the GitHub remote.');
            $this->gitOrFail(['fetch', '--prune', $settings->remote_name, $settings->branch], 'Unable to fetch the configured GitHub branch. Check repository access and branch settings.');

            $remoteBranch = $settings->remote_name.'/'.$settings->branch;
            $this->gitOrFail(['branch', '--force', $settings->branch, $remoteBranch], 'Unable to create the configured local branch.');
            $this->gitOrFail(['symbolic-ref', 'HEAD', 'refs/heads/'.$settings->branch], 'Unable to select the configured local branch.');
            $this->gitOrFail(['reset', '--mixed', $remoteBranch], 'Unable to register the existing application files with the fetched Git branch.');

            return true;
        } catch (\Throwable $exception) {
            // Only remove the .git directory created by this attempt. The
            // application files, environment, and uploads are never touched.
            if ($initialized && is_dir($gitDirectory)) {
                File::deleteDirectory($gitDirectory);
            }

            throw $exception;
        }
    }

    public function status(?ApplicationUpdateSetting $settings = null): array
    {
        $settings ??= $this->settings();
        $base = [
            'configured' => false,
            'status' => 'Disabled',
            'message' => 'Git repository integration is disabled.',
            'local' => null,
            'remote' => null,
            'commits' => [],
            'local_commits' => [],
            'changed_files' => [],
            'local_changes' => [],
            'untracked_files' => [],
        ];

        if (! $settings->enabled) {
            return $base;
        }

        $this->validateConfiguration($settings);
        $this->initializeRepository($settings);
        $this->assertRepository();

        $currentBranch = trim($this->git(['branch', '--show-current'])['output']);
        if ($currentBranch !== $settings->branch) {
            return array_merge($base, [
                'configured' => true,
                'status' => 'Branch Not Found',
                'message' => 'The deployed checkout is not currently on the configured branch.',
                'local' => trim($this->git(['rev-parse', 'HEAD'])['output']),
            ]);
        }

        $local = trim($this->git(['rev-parse', 'HEAD'])['output']);
        $remote = $this->git(['remote', 'get-url', $settings->remote_name]);
        $this->assertRepositoryMatches($settings, trim($remote['output']));

        $branch = $this->git(['rev-parse', '--verify', $settings->remote_name.'/'.$settings->branch], false);
        if ($branch['code'] !== 0) {
            return array_merge($base, [
                'configured' => true,
                'status' => 'Branch Not Found',
                'message' => 'The configured branch was not found on the configured remote. Test the connection first.',
                'local' => $local,
            ]);
        }

        $target = trim($branch['output']);
        $ahead = trim($this->git(['rev-list', '--count', $settings->remote_name.'/'.$settings->branch.'..HEAD'])['output']) !== '0';
        $behindCount = (int) trim($this->git(['rev-list', '--count', 'HEAD..'.$settings->remote_name.'/'.$settings->branch])['output']);
        $rows = $this->commitList('HEAD..'.$settings->remote_name.'/'.$settings->branch);
        $localRows = $this->commitList($settings->remote_name.'/'.$settings->branch.'..HEAD');

        $worktreeLines = array_values(array_filter(preg_split('/\R/', trim($this->git(['status', '--porcelain'])['output']))));
        $trackedChanges = array_values(array_filter($worktreeLines, static fn (string $line): bool => ! str_starts_with($line, '??') && ! str_starts_with($line, '!!')));
        $clean = $trackedChanges === [];
        $localChangesMatchTarget = ! $clean
            && $this->git(['diff', '--quiet', $settings->remote_name.'/'.$settings->branch, '--'], false)['code'] === 0;
        $deployable = $clean || $localChangesMatchTarget;

        $status = $deployable
            ? ($ahead ? 'Diverged Branch' : ($behindCount > 0 ? 'Update Available' : 'Up to date'))
            : 'Local Changes Detected';

        $message = match ($status) {
            'Diverged Branch' => 'The server branch has commits that are not on GitHub. Review the server-only commits before recovering the branch history.',
            'Update Available' => $behindCount.' update(s) are available for review.',
            'Local Changes Detected' => 'Deployment is blocked because tracked server changes exist. Review them before continuing.',
            default => 'The server is synchronized with the configured GitHub branch.',
        };

        return [
            'configured' => true,
            'status' => $status,
            'message' => $message,
            'local' => $local,
            'remote' => $target,
            'commits' => $rows,
            'local_commits' => $localRows,
            'changed_files' => array_values(array_filter(preg_split('/\R/', trim($this->git(['diff', '--name-status', 'HEAD', $settings->remote_name.'/'.$settings->branch])['output'])))),
            'local_changes' => $trackedChanges,
            'untracked_files' => array_values(array_filter($worktreeLines, static fn (string $line): bool => str_starts_with($line, '??'))),
            'local_changes_match_target' => $localChangesMatchTarget,
        ];
    }

    public function fetch(ApplicationUpdateSetting $settings): array
    {
        $this->validateConfiguration($settings);
        $this->initializeRepository($settings);
        $this->assertRepository();

        $remote = $this->git(['remote', 'get-url', $settings->remote_name]);
        $this->assertRepositoryMatches($settings, trim($remote['output']));
        $this->gitOrFail(['fetch', '--prune', $settings->remote_name, $settings->branch], 'Unable to fetch the configured GitHub repository. Check repository access and branch settings.');

        return $this->status($settings);
    }

    public function pullLatest(ApplicationUpdateSetting $settings): array
    {
        $handle = $this->lock();

        try {
            $status = $this->fetch($settings);
            if ($status['status'] !== 'Up to date' && $status['status'] !== 'Update Available') {
                throw new \RuntimeException($status['message']);
            }

            if ($status['status'] === 'Update Available') {
                $this->gitOrFail(['merge', '--ff-only', $settings->remote_name.'/'.$settings->branch], 'Fast-forward pull was not possible. Review the branch history manually.');
            }

            return $this->status($settings);
        } finally {
            $this->unlock($handle);
        }
    }

    public function resetToRemote(ApplicationUpdateSetting $settings, bool $discardLocalChanges = false): array
    {
        $handle = $this->lock();

        try {
            $status = $this->fetch($settings);
            $hasServerOnlyCommits = $status['local_commits'] !== [];
            $isCleanDivergence = $status['status'] === 'Diverged Branch';
            $discardableDivergence = $discardLocalChanges
                && $hasServerOnlyCommits
                && $status['status'] === 'Local Changes Detected';

            if (! $hasServerOnlyCommits || (! $isCleanDivergence && ! $discardableDivergence)) {
                throw new \RuntimeException('No recoverable server-only branch history was found. Review tracked server changes before trying again.');
            }

            $recoveryBranch = 'deployment-recovery/'.now()->format('YmdHis').'-'.Str::lower(Str::random(6));
            $this->gitOrFail(['branch', $recoveryBranch, 'HEAD'], 'Unable to preserve the server-only branch history before recovery.');
            $this->gitOrFail(['reset', '--hard', $settings->remote_name.'/'.$settings->branch], 'The server branch could not be synchronized with GitHub. Its previous history is preserved on '.$recoveryBranch.'.');

            $result = $this->status($settings);
            $result['recovery_branch'] = $recoveryBranch;

            return $result;
        } finally {
            $this->unlock($handle);
        }
    }

    public function deploy(ApplicationUpdateSetting $settings, int $adminId, bool $discardLocalChanges = false): ApplicationDeployment
    {
        $handle = $this->lock();

        try {
            $status = $this->fetch($settings);
            $previousCommit = $status['local'];
            $targetCommit = $status['remote'];
            $commitsApplied = count($status['commits']);
            $sourceAlreadySynchronized = false;

            if ($discardLocalChanges && $status['status'] === 'Local Changes Detected') {
                // Reset directly to the fetched remote target. Resetting to HEAD
                // first can briefly restore an old/broken bundle and then fail
                // before the fast-forward merge, leaving the storefront blank.
                $this->gitOrFail(['reset', '--hard', $targetCommit], 'The local tracked changes could not be discarded.');
                $sourceAlreadySynchronized = true;
                $status = $this->fetch($settings);
            }

            if (! $sourceAlreadySynchronized && $status['status'] !== 'Update Available') {
                throw new \RuntimeException($status['message']);
            }

            if (! $sourceAlreadySynchronized && ! empty($status['local_changes_match_target'])) {
                $this->gitOrFail(['reset', '--hard', $status['remote']], 'The checkout could not be synchronized with the remote update.');
                $sourceAlreadySynchronized = true;
            }

            $deployment = ApplicationDeployment::create([
                'repository_url' => $settings->repository_url,
                'branch' => $settings->branch,
                'previous_commit' => $previousCommit,
                'target_commit' => $targetCommit,
                'status' => 'running',
                'commits_applied' => $commitsApplied,
                'started_by' => $adminId,
                'started_at' => now(),
                'migration_status' => 'not_run',
                'health_status' => 'not_run',
                'safe_log' => 'Repository access and fast-forward validation passed.',
            ]);

            try {
                if (! $sourceAlreadySynchronized) {
                    $this->gitOrFail(['merge', '--ff-only', $settings->remote_name.'/'.$settings->branch], 'Fast-forward deployment was not possible.');
                }
                $deployment->deployed_commit = trim($this->git(['rev-parse', 'HEAD'])['output']);

                if ($settings->run_migrations) {
                    $this->artisan('migrate', '--force');
                    $deployment->migration_status = 'successful';
                } else {
                    $deployment->migration_status = 'skipped';
                }

                if ($settings->clear_cache) {
                    $this->artisan('optimize:clear');
                    app(StorefrontPageCache::class)->invalidate();
                    $pruned = app(FileCacheService::class)->pruneExpired();
                    $pruneNote = ($pruned['deleted'] ?? 0) > 0
                        ? " Pruned {$pruned['deleted']} expired file-cache entry(s) ({$pruned['freed_formatted']})."
                        : '';
                    $deployment->safe_log .= "\nApplication and storefront caches cleared (source-only deploy without backup).{$pruneNote}";
                }

                if ($settings->health_check) {
                    DB::select('SELECT 1');
                    $deployment->health_status = 'passed';
                } else {
                    $deployment->health_status = 'skipped';
                }

                $deployment->status = 'success';
                $deployment->completed_at = now();
                $deployment->save();

                return $deployment;
            } catch (\Throwable $exception) {
                $deployment->status = 'failed';
                $deployment->failed_stage = $deployment->migration_status === 'successful' ? 'health_or_finish' : 'source_or_migration';
                $deployment->error_summary = $this->safeError($exception->getMessage());
                $deployment->completed_at = now();
                $deployment->save();
                throw $exception;
            }
        } finally {
            $this->unlock($handle);
        }
    }

    public function rollback(ApplicationDeployment $deployment, int $adminId): ApplicationDeployment
    {
        if ($deployment->status !== 'success' || ! $deployment->previous_commit) {
            throw new \RuntimeException('Only a successful deployment with a recorded previous commit can be rolled back.');
        }

        $settings = $this->settings();
        $handle = $this->lock();

        try {
            $this->assertRepository();
            $current = trim($this->git(['rev-parse', 'HEAD'])['output']);
            $expectedCurrent = $deployment->deployed_commit ?: $deployment->target_commit;
            if ($this->git(['merge-base', '--is-ancestor', $expectedCurrent, $current], false)['code'] !== 0) {
                throw new \RuntimeException('This deployment is not part of the current source history. Check the current Git status before rolling back.');
            }

            $trackedChanges = trim($this->git(['status', '--porcelain'])['output']);
            if (array_filter(preg_split('/\R/', $trackedChanges), static fn (string $line): bool => $line !== '' && ! str_starts_with($line, '??'))) {
                throw new \RuntimeException('Tracked server changes must be reviewed before source rollback.');
            }

            $this->gitOrFail(['reset', '--hard', $deployment->previous_commit], 'Source rollback failed. The branch could not be returned to its previous commit.');
            app(StorefrontPageCache::class)->invalidate();
            try {
                app(FileCacheService::class)->pruneExpired();
                $this->artisan('optimize:clear');
            } catch (\Throwable) {
                // Keep rollback non-fatal if CLI binary is unavailable in this SAPI.
            }

            return ApplicationDeployment::create([
                'repository_url' => $settings->repository_url,
                'branch' => $settings->branch,
                'previous_commit' => $current,
                'target_commit' => $deployment->previous_commit,
                'deployed_commit' => trim($this->git(['rev-parse', 'HEAD'])['output']),
                'status' => 'success',
                'started_by' => $adminId,
                'started_at' => now(),
                'completed_at' => now(),
                'rollback_of' => $deployment->id,
                'migration_status' => 'not_run',
                'health_status' => 'skipped',
                'safe_log' => 'Source rollback completed (no database backup created or restored). Caches cleared; review database migrations manually.',
            ]);
        } finally {
            $this->unlock($handle);
        }
    }

    /** @return list<array{name:string, commit:string}> */
    public function recoveryBranches(): array
    {
        if (! is_dir(base_path('.git'))) {
            return [];
        }

        $result = $this->git(['for-each-ref', '--format=%(refname:short)%09%(objectname:short)', 'refs/heads/deployment-recovery'], false);
        if ($result['code'] !== 0 || $result['output'] === '') {
            return [];
        }

        $branches = [];
        foreach (array_filter(preg_split('/\R/', trim($result['output']))) as $line) {
            $parts = explode("\t", $line, 2);
            $branches[] = ['name' => $parts[0], 'commit' => $parts[1] ?? ''];
        }

        return $branches;
    }

    /**
     * Compact Git object packs when sufficient free disk headroom is verified.
     *
     * @return array{before_formatted:string, after_formatted:string}
     */
    public function optimizeRepository(ApplicationUpdateSetting $settings): array
    {
        $handle = $this->lock();

        try {
            $this->validateConfiguration($settings);
            $this->assertRepository();

            $diagnostics = app(StorageDiagnosticsService::class);
            $before = $diagnostics->gitStats();
            $disk = $diagnostics->diskHealth();
            $requiredHeadroom = max((int) ($before['bytes'] ?? 0), 26214400);

            if (! empty($disk['quota_exceeded']) || (is_numeric($disk['free_bytes'] ?? null) && (int) $disk['free_bytes'] < $requiredHeadroom)) {
                throw new \RuntimeException('Insufficient free disk headroom to safely repack .git objects. Free more storage first.');
            }

            $this->gitOrFail(['gc', '--prune=now'], 'Unable to optimize Git repository objects.');
            \Illuminate\Support\Facades\Cache::forget('system-health.project-storage');
            $after = $diagnostics->gitStats();

            return [
                'before_formatted' => $before['formatted'],
                'after_formatted' => $after['formatted'],
            ];
        } finally {
            $this->unlock($handle);
        }
    }

    public function pruneRecoveryBranches(): int
    {
        $handle = $this->lock();

        try {
            $this->assertRepository();
            $branches = $this->recoveryBranches();
            $deleted = 0;

            foreach ($branches as $branch) {
                if (! str_starts_with($branch['name'], 'deployment-recovery/')) {
                    continue;
                }
                if ($this->git(['branch', '-D', $branch['name']], false)['code'] === 0) {
                    $deleted++;
                }
            }

            return $deleted;
        } finally {
            $this->unlock($handle);
        }
    }

    private function commitList(string $range): array
    {
        $commits = $this->git(['log', '--format=%H%x1f%h%x1f%an%x1f%aI%x1f%s', $range, '-n', '50']);
        $rows = [];

        foreach (array_filter(preg_split('/\R/', trim($commits['output']))) as $line) {
            $parts = explode("\x1f", $line, 5);
            if (count($parts) === 5) {
                $rows[] = [
                    'hash' => $parts[0],
                    'short' => $parts[1],
                    'author' => $parts[2],
                    'date' => $parts[3],
                    'subject' => $parts[4],
                ];
            }
        }

        return $rows;
    }

    public function deploymentCommitSubjects(iterable $deployments): array
    {
        $subjects = [];

        foreach ($deployments as $deployment) {
            $commit = trim((string) ($deployment->deployed_commit ?: $deployment->target_commit));
            if (! preg_match('/^[a-f0-9]{7,40}$/i', $commit)) {
                continue;
            }

            $result = $this->git(['show', '-s', '--format=%s', $commit], false);
            if ($result['code'] === 0 && $result['output'] !== '') {
                $subjects[$commit] = Str::limit($result['output'], 180);
            }
        }

        return $subjects;
    }

    private function validateConfiguration(ApplicationUpdateSetting $settings): void
    {
        $urlPattern = '#^(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?|git@github\.com:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\.git)$#';

        if ($settings->provider !== 'github' || ! in_array($settings->repository_type, ['public', 'private'], true) || ! preg_match($urlPattern, trim((string) $settings->repository_url))) {
            throw new \RuntimeException('Enter a valid GitHub repository URL.');
        }

        if (! preg_match('/^[A-Za-z0-9._-]{1,100}$/', (string) $settings->branch) || ! preg_match('/^[A-Za-z0-9._-]{1,50}$/', (string) $settings->remote_name)) {
            throw new \RuntimeException('Branch or remote name is invalid.');
        }

        if ($settings->repository_type === 'private' && ! in_array($settings->authentication, ['ssh', 'pat'], true)) {
            throw new \RuntimeException('Private repositories require SSH deploy key or personal access token authentication.');
        }
    }

    private function assertRepository(): void
    {
        if (! is_dir(base_path('.git'))) {
            throw new \RuntimeException('This installation is not currently managed by Git.');
        }
    }

    private function assertRepositoryMatches(ApplicationUpdateSetting $settings, string $actual): void
    {
        $normalize = static function (string $value): string {
            $value = strtolower(trim($value));
            $value = preg_replace('#^https://github\.com/#', 'github:', $value);
            $value = preg_replace('#^git@github\.com:#', 'github:', $value);

            return preg_replace('/\.git$/', '', rtrim($value, '/'));
        };

        if ($normalize($actual) !== $normalize((string) $settings->repository_url)) {
            throw new \RuntimeException('The configured repository does not match the repository deployed in this application directory.');
        }
    }

    private function git(array $arguments, bool $throw = true): array
    {
        $environment = [];
        $secret = $this->secret();
        $temporaryCredential = null;
        $settings = $this->settings();

        if ($secret !== null && $settings->authentication === 'ssh') {
            $temporaryCredential = storage_path('app/.git-deploy-key');
            File::ensureDirectoryExists(dirname($temporaryCredential));
            File::put($temporaryCredential, $secret);
            @chmod($temporaryCredential, 0600);
            $environment['GIT_SSH_COMMAND'] = 'ssh -i "'.$temporaryCredential.'" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new';
        } elseif ($secret !== null && $settings->authentication === 'pat') {
            $temporaryCredential = storage_path(PHP_OS_FAMILY === 'Windows' ? 'app/.git-askpass.bat' : 'app/.git-askpass');
            File::ensureDirectoryExists(dirname($temporaryCredential));
            if (PHP_OS_FAMILY === 'Windows') {
                File::put($temporaryCredential, "@echo off\r\necho ".$secret."\r\n");
            } else {
                File::put($temporaryCredential, "#!/bin/sh\nprintf '%s\\n' ".escapeshellarg($secret)."\n");
                @chmod($temporaryCredential, 0700);
            }
            $environment['GIT_ASKPASS'] = $temporaryCredential;
            $environment['GIT_TERMINAL_PROMPT'] = '0';
        }

        try {
            $process = new Process(array_merge([$this->gitBinary()], $arguments), base_path(), $environment, null, 60);
            $process->run();
            $result = [
                'code' => $process->getExitCode() ?? 1,
                'output' => trim($process->getOutput()),
                'error' => trim($process->getErrorOutput()),
            ];

            if ($throw && $result['code'] !== 0) {
                throw new \RuntimeException($this->safeError($result['error'] ?: 'Git operation failed.'));
            }

            return $result;
        } finally {
            if ($temporaryCredential && is_file($temporaryCredential)) {
                @unlink($temporaryCredential);
            }
        }
    }

    private function gitOrFail(array $arguments, string $message): void
    {
        $result = $this->git($arguments, false);

        if ($result['code'] !== 0) {
            $details = $this->safeError($result['error'] ?: $result['output']);

            throw new \RuntimeException($details ? $message.' '.$details : $message);
        }
    }

    private function gitBinary(): string
    {
        if ($this->gitBinary !== null) {
            return $this->gitBinary;
        }

        $configured = trim((string) config('application-update.git_binary', ''));
        $candidates = $configured !== ''
            ? [$configured]
            : (array) config('application-update.git_binary_candidates', []);

        if (PHP_OS_FAMILY === 'Windows') {
            $candidates = array_merge($configured !== '' ? [$configured] : [], ['git']);
        }

        foreach (array_unique(array_filter(array_map('trim', $candidates))) as $candidate) {
            try {
                $process = new Process([$candidate, '--version'], base_path(), null, null, 10);
                $process->run();

                if ($process->getExitCode() === 0) {
                    return $this->gitBinary = $candidate;
                }
            } catch (\Throwable) {
                continue;
            }
        }

        throw new \RuntimeException('Git is not available to the PHP process. On cPanel, set APPLICATION_UPDATE_GIT_BINARY=/usr/bin/git in .env, then run php artisan optimize:clear. If /usr/bin/git is missing, ask the host for the output of command -v git and use that path.');
    }

    private function artisan(string ...$arguments): void
    {
        $php = $this->phpBinary();
        $process = new Process(array_merge([$php, base_path('artisan')], $arguments), base_path(), null, null, 300);
        $process->run();

        if ($process->getExitCode() !== 0) {
            throw new \RuntimeException('Approved deployment task failed.');
        }
    }

    private function phpBinary(): string
    {
        $binary = (string) PHP_BINARY;
        if ($binary !== '' && PHP_SAPI === 'cli' && is_executable($binary)) {
            return $binary;
        }

        foreach (['/usr/local/bin/ea-php83', '/usr/local/bin/php', '/usr/bin/php', 'php'] as $candidate) {
            if ($candidate === 'php' || is_executable($candidate)) {
                return $candidate;
            }
        }

        return $binary !== '' ? $binary : 'php';
    }

    private function secret(): ?string
    {
        $encrypted = $this->settings()->encrypted_secret;
        if (! $encrypted) {
            return null;
        }

        try {
            return Crypt::decryptString($encrypted);
        } catch (\Throwable) {
            return null;
        }
    }

    private function safeError(string $error): string
    {
        return preg_replace('/(?:token|password|secret|private.?key|authorization)[^\s]*/i', '[REDACTED]', substr($error, 0, 2000));
    }

    private function lock()
    {
        $path = storage_path('app/'.self::LOCK_FILE);
        File::ensureDirectoryExists(dirname($path));
        $handle = fopen($path, 'c');

        if (! $handle || ! flock($handle, LOCK_EX | LOCK_NB)) {
            throw new \RuntimeException('Another application deployment is already in progress.');
        }

        return $handle;
    }

    private function unlock($handle): void
    {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
}
