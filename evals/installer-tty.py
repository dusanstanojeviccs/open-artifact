import os, pty, select, time, tempfile, pathlib, json, shutil, shlex, re
repo=pathlib.Path(__file__).resolve().parent.parent
version=re.search(r'^version = "([^"]+)"', (repo/'Cargo.toml').read_text(), re.M)[1]
binary=repo/('target/'+os.environ['RELEASE_TARGET']+'/release/open-artifact' if os.environ.get('RELEASE_TARGET') else 'target/debug/open-artifact')
with tempfile.TemporaryDirectory(prefix='oa-prompt-') as tmp:
 d=pathlib.Path(tmp); src=d/'runtime'; (src/'bin').mkdir(parents=True)
 (src/'VERSION').write_text(version+'\n')
 (src/'bin'/'node').symlink_to(shutil.which('node'))
 (src/'bin'/'open-artifact').write_text('#!/bin/sh\nexec '+shlex.quote(str(binary))+' "$@"\n'); (src/'bin'/'open-artifact').chmod(0o700)
 env=dict(os.environ,OPEN_ARTIFACT_INSTALL_DIR=str(d/'installed'),OPEN_ARTIFACT_CONFIG_DIR=str(d/'config'),OPEN_ARTIFACT_BIN_DIR=str(d/'bin'),OPEN_ARTIFACT_NO_SERVICE='1')
 env.pop('ARTIFACT_USERNAME',None); env.pop('ARTIFACT_PASSWORD',None); env.pop('ARTIFACT_API_TOKEN',None)
 pid, fd=pty.fork()
 if pid==0:
  # Simulate curl | bash: prompts must use /dev/tty instead of stdin.
  null=os.open('/dev/null',os.O_RDONLY); os.dup2(null,0)
  os.execve(shutil.which('node'),['node',str(repo/'scripts/install-runtime.mjs'),str(src)],env)
 output=b''; sent=0; deadline=time.time()+20
 prompts=[b'Admin username [admin]:',b'hidden):',b'Confirm password:']
 replies=[b'tty-owner\n',b'disposable-prompt-test-password\n',b'disposable-prompt-test-password\n']
 while time.time()<deadline:
  if select.select([fd],[],[],0.1)[0]:
   try: chunk=os.read(fd,4096)
   except OSError: break
   if not chunk: break
   output+=chunk
   if sent<len(prompts) and prompts[sent] in output: os.write(fd,replies[sent]); sent+=1
 else:
  os.kill(pid,15); raise Exception('Prompt timed out')
 _,status=os.waitpid(pid,0)
 assert os.waitstatus_to_exitcode(status)==0, output.decode()
 assert sent==3
 assert b'disposable-prompt-test-password' not in output, 'Password was echoed'
 settings=json.loads((d/'config/config.json').read_text())
 assert settings['username']=='tty-owner'
 assert settings['password']=='disposable-prompt-test-password'
 assert 'api_token' not in settings
 print('TTY installer passed: piped stdin, chosen username, hidden password and confirmation, private config, no API token.')
