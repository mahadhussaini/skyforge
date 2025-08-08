#!/usr/bin/env node
import { Command } from 'commander'
import chalk from 'chalk'
import fs from 'fs'
import path from 'path'
import YAML from 'yaml'
import fetch from 'node-fetch'
import { z } from 'zod'

const program = new Command()
program.name('stratopilot').description('StratoPilot CLI (prototype)').version('0.1.0')

const apiBase = process.env.STRATOPILOT_API || 'http://localhost:4000'

program
  .command('init')
  .description('Create a stratopilot.yaml intent file in the current directory')
  .option('-n, --name <name>', 'App name')
  .option('-g, --git <url>', 'Git URL')
  .action((opts) => {
    const file = path.join(process.cwd(), 'stratopilot.yaml')
    if (fs.existsSync(file)) {
      console.log(chalk.yellow('stratopilot.yaml already exists'))
      process.exit(0)
    }
    const doc = {
      name: opts.name || path.basename(process.cwd()),
      git: opts.git || 'https://github.com/example/repo.git',
      regions: ['us-east', 'eu-west'],
      budget: 1000,
      intents: {
        latencyP95Ms: 300,
        compliance: ['SOC2']
      }
    }
    fs.writeFileSync(file, YAML.stringify(doc))
    console.log(chalk.green('Created stratopilot.yaml'))
  })

const deploySchema = z.object({ name: z.string(), git: z.string().url(), regions: z.string(), budget: z.number() })

program
  .command('deploy')
  .description('Trigger a deployment')
  .requiredOption('--name <name>', 'App name')
  .requiredOption('--git <url>', 'Git URL')
  .requiredOption('--regions <list>', 'Comma-separated region list, e.g. us-east,eu-west')
  .requiredOption('--budget <usd>', 'Monthly budget in USD', (v) => Number(v))
  .action(async (opts) => {
    const parsed = deploySchema.safeParse({ name: opts.name, git: opts.git, regions: opts.regions, budget: Number(opts.budget) })
    if (!parsed.success) {
      console.error(chalk.red('Invalid options'), parsed.error.issues)
      process.exit(1)
    }
    console.log(chalk.cyan('Registering repo & triggering deployment…'))
    const res = await fetch(`${apiBase}/deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data)
    })
    if (!res.ok) {
      console.error(chalk.red('API error:'), await res.text())
      process.exit(1)
    }
    const json = await res.json()
    console.log(chalk.green('Deployment started:'), json)
    console.log(`View dashboard: http://localhost:5173`)
  })

const rollbackSchema = z.object({ id: z.string() })

program
  .command('rollback')
  .description('Trigger a rollback for a deployment')
  .requiredOption('--id <deploymentId>', 'Deployment ID')
  .action(async (opts) => {
    const parsed = rollbackSchema.safeParse({ id: opts.id })
    if (!parsed.success) {
      console.error(chalk.red('Invalid options'), parsed.error.issues)
      process.exit(1)
    }
    console.log(chalk.cyan(`Rolling back deployment ${opts.id}…`))
    const res = await fetch(`${apiBase}/deployments/${opts.id}/rollback`, { method: 'POST' })
    if (!res.ok) {
      console.error(chalk.red('API error:'), await res.text())
      process.exit(1)
    }
    const json = await res.json()
    console.log(chalk.green('Rollback started:'), json)
  })

program.parse(process.argv)

