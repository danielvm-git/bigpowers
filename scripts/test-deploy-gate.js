#!/usr/bin/env node
// story: e86s04
// The table of commands that are, or are not, a production deploy (scripts/lib/deploy-gate.js).
// The envelopes (Claude ask, deny elsewhere) are in scripts/test-deploy-ask-hook.sh, which runs this first.
'use strict';
const { deployRule } = require('./lib/deploy-gate.js');

const DEPLOYS = [
  // the commands skills/deploy names
  'vercel deploy --prod --token $VERCEL_TOKEN',
  'netlify deploy --prod --auth $NETLIFY_AUTH_TOKEN --dir $ARTIFACT_DIR',
  'rsync -avz $ARTIFACT_DIR/ $DEPLOY_SSH_USER@$DEPLOY_SSH_HOST:$DEPLOY_SSH_PATH',
  '$DEPLOY_COMMAND', 'eval "$DEPLOY_COMMAND"', 'bash -c "${DEPLOY_COMMAND}"',
  // quoting, chaining, wrappers and launchers
  'vercel --prod', 'ver"cel" "--prod"', "v'ercel' --pr\\od", 'npm run build && vercel --prod',
  'npm test;vercel --prod', 'echo "$(vercel --prod)"', "bash -c 'cd web && vercel --prod'",
  'sudo -u ci vercel --prod', 'CI=1 timeout 60 vercel --prod | tee log', 'npx -y vercel@latest --prod',
  'pnpm dlx vercel --prod', 'pnpm vercel --prod', 'yarn vercel --prod', 'bunx vercel --prod', 'npm exec vercel -- --prod',
  './node_modules/.bin/vercel --prod', 'rtk vercel --prod', 'doppler run -- fly deploy',
  'if true; then vercel --prod; fi', 'for i in 1 2; do vercel --prod; done', 'ssh box "vercel --prod"',
  "bash <<'EOF'\nvercel --prod\nEOF", 'cat <<EOF\n$(vercel --prod)\nEOF', "cat > a <<'EOF'\nx\nEOF\nvercel --prod",
  // the platforms
  'vercel --target=production', 'vercel deploy --target production', 'vercel promote dpl_1', 'vercel rollback',
  'vercel --token x --cwd web --prod', 'ntl deploy -p', 'fly deploy', 'flyctl --app shop deploy', 'wrangler deploy',
  'wrangler publish', 'wrangler pages deploy dist', 'firebase --project shop deploy', 'railway up', 'eb deploy',
  'gcloud run deploy api --image x', 'gcloud app deploy', 'aws ecs update-service --service api',
  'aws lambda update-function-code --function-name f', 'cdk deploy ShopStack', 'sam deploy', 'kamal deploy',
  'heroku container:release web', 'git push heroku feat:master', 'git push production v1',
  'gh workflow run deploy.yml', 'gh workflow run release.yml -f environment=production',
  // a target must be named production for these
  'kubectl apply -f k8s/prod/', 'kubectl --context prod rollout restart deploy/api', 'helm upgrade api ./c -n production',
  'terraform -chdir=envs/prod apply', 'terraform apply -var-file=prod.tfvars', 'pulumi up -s shop-prod',
  'serverless deploy --stage prod', 'ansible-playbook -i inventories/production site.yml',
  'kubectl apply --dry-run=none -f prod.yml', 'rsync -a dist/ www@prod.example.com:/srv',
  // project scripts
  'npm run deploy', 'npm run deploy:prod', 'yarn deploy', 'pnpm run release:production', 'make deploy',
  'make deploy-prod', 'make deploy ENV=production', './deploy.sh', 'bash scripts/deploy.sh', 'bin/deploy-prod',
  'just deploy', 'bash ./scripts/deploy-production.sh --yes', 'ENV=production npm run deploy',
];

const HARMLESS = [
  'vercel', 'vercel deploy', 'vercel build --prod', 'vercel env pull --environment=production', 'vercel logs --prod',
  'vercel ls --prod', 'vercel --prod --help', 'netlify deploy', 'netlify build', 'netlify deploy --dir prod',
  'fly status', 'fly logs -a deploy-api', 'fly deploy --app shop-staging', 'fly deploy --help', 'fly deploy --config fly.staging.toml',
  'wrangler deploy --dry-run', 'wrangler deploy --env staging', 'wrangler dev', 'wrangler pages deploy dist --branch preview',
  'firebase hosting:channel:deploy pr-1', 'firebase deploy --project shop-staging', 'cdk deploy ShopStackStaging', 'cdk diff',
  'serverless deploy', 'serverless deploy --stage dev', 'kubectl get deploy -n prod', 'kubectl apply -f k8s/dev',
  'kubectl rollout status deploy/api -n prod', 'kubectl logs deploy/api -n prod', 'kubectl apply -n prod --dry-run=server -f x.yml',
  'terraform plan -var-file=prod.tfvars', 'terraform apply', 'helm template api -n prod', 'pulumi preview -s prod',
  'npm run deploy:staging', 'npm run deploy:preview', 'npm run test:deploy', 'npm run deploy -- --dry-run', 'ENV=staging npm run deploy',
  'make deploy ENV=staging', 'npm run build', 'npm install --production', 'npm i vercel --prod', 'pnpm add vercel --prod',
  'bash scripts/test-deploy-ask-hook.sh claude', 'node scripts/lib/deploy-gate.js', 'cat scripts/deploy.sh', 'vim deploy.sh',
  'grep -rn "vercel --prod" docs', 'echo vercel --prod', 'which vercel', 'git commit -m "docs: run vercel --prod"',
  'git push origin feat/deploy-prod', 'git log --grep production', 'git checkout -b deploy', 'ls deploy', 'cd deploy && ls',
  'gh workflow run test.yml', 'gh workflow view deploy.yml', 'gh run list --workflow deploy.yml', 'NODE_ENV=production npm run build',
  'NODE_ENV=production node server.js', 'docker build -t shop:prod .', 'rsync -a a/ b/', 'curl https://prod.example.com', '# vercel --prod', '',
  "cat > docs/deploy.md <<'EOF'\nvercel --prod\nEOF", 'cat > run.sh <<EOF\nvercel --prod\nEOF\nchmod +x run.sh',
  'git commit -m "$(cat <<\'EOF\'\ndocs: how to deploy\n\nvercel --prod\nEOF\n)"',
];

let failed = 0;
const check = (commands, want) => {
  for (const command of commands) {
    const rule = deployRule(command);
    if (Boolean(rule) !== want) { failed += 1; console.log(`  FAIL ${want ? 'missed deploy' : 'false alarm'}: ${command}${rule ? ` (${rule})` : ''}`); }
  }
};
check(DEPLOYS, true);
check(HARMLESS, false);
console.log(`deploy-gate table: ${DEPLOYS.length + HARMLESS.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
