# Check the queue boundary and execute the eligibility step without contacting GitHub.
require 'open3'
require 'tempfile'
require 'yaml'

def workflow(name)
  YAML.safe_load(File.read(File.join(__dir__, "../../.github/workflows/#{name}.yml")))
end

deploy = workflow('deploy')
jobs = deploy.fetch('jobs')
check = jobs.fetch('eligibility')
signed = jobs.fetch('signed')
unsigned = jobs.fetch('unsigned')
raise 'A stale rerun could take the queue before validation' if deploy.key?('concurrency') || check.key?('concurrency')
raise 'The signed job must wait for validation' unless signed['needs'] == 'eligibility'
raise 'A partial retry could reuse stale validation' unless signed['if'] == 'needs.eligibility.outputs.attempt == github.run_attempt'
raise 'Signed deployments must queue without replacing pending jobs' unless signed['concurrency']['queue'] == 'max'
group = signed['concurrency'].fetch('group')
raise 'An unsigned deployment could cancel a signed one' if group == unsigned['concurrency']['group']
raise 'A rejected restore could replace a pending deployment' if group == workflow('restore-from-tag')['concurrency']['group']
raise 'Unsigned builds must not receive the signing key' if unsigned.key?('secrets')
# YAML 1.1 reads the `on` key as true.
schedules = deploy.fetch(true).fetch('schedule', []).map { |entry| entry.fetch('cron') }
raise 'Signed indexes expire unless re-signed weekly' unless schedules.size == 1 && schedules.first.match?(/\A\d+ \d+ \* \* [0-6]\z/)
raise 'A scheduled run must not rebuild the unsigned site' unless unsigned['if'].include?("github.event_name != 'schedule'")

script = check.fetch('steps').find { |step| step['id'] == 'check' }.fetch('run')
stub = <<~SH
  gh() {
    test "$*" = "api repos/josh-wong/docs-scalardb/git/ref/heads/main --jq .object.sha" || exit 2
    test -n "$MAIN" || exit 3
    echo "$MAIN"
  }
SH

def check_attempt(script, expected, overrides = {})
  Tempfile.create('eligibility') do |output|
    env = {
      'GITHUB_REPOSITORY' => 'josh-wong/docs-scalardb', 'GITHUB_REF' => 'refs/heads/main',
      'GITHUB_RUN_ATTEMPT' => '2', 'GITHUB_OUTPUT' => output.path, 'GITHUB_SHA' => 'current', 'MAIN' => 'current'
    }
    log, status = Open3.capture2e(env.merge(overrides), 'bash', '-e', '-c', script, unsetenv_others: true)
    expected_output = expected ? "attempt=2\n" : ''
    unless status.success? == expected && output.read == expected_output
      raise "Unexpected eligibility for #{overrides.inspect} (#{log})"
    end
  end
end

check_attempt(stub + script, true)
check_attempt(stub + script, false, 'GITHUB_SHA' => 'stale')
check_attempt(stub + script, false, 'GITHUB_REF' => 'refs/heads/feature')
check_attempt(stub + script, false, 'GITHUB_REPOSITORY' => 'other/docs')
check_attempt(stub + script, false, 'MAIN' => '')
puts 'Signed deployment eligibility checks passed.'
