import fs from 'fs';
import path from 'path';
import request from 'request';
import rq from 'request-promise-native';
import crypto from 'crypto';
import Bundled from './bundled';
import Days from './days';

const DataEndpoint = 'http://chinese-holidays-data.basten.me/data';
const IndexUrl = `${DataEndpoint}/index.json`;
const defaultCacheRoot = path.resolve(__dirname, '..');
const version = '1.9.0';
const userAgent = `chinese-holidays-node/${version}`;

// TODO: checkUpdateInterval 检查更新周期

// 1. check index file changed
// 2. down load index and data file to new cache dir
// 3. check file syntax
// 4. swithc to new cache dir
const Cache = {
  verbose: false,
  events(cacheRoot) {
    return this.loadEventsFromRemote(cacheRoot);
  },

  loadEventsFromRemote(cacheRoot = defaultCacheRoot) {
    const self = this;
    const cacheDir = path.resolve(cacheRoot, 'cache');
    const newCacheDir = path.resolve(cacheRoot, 'cache_temp');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.mkdirSync(newCacheDir, { recursive: true });

    return new Promise((resolve, reject) => {
      if (self.verbose) {
        console.log(`loading data from ${IndexUrl}`);
      }

      const options = {
        url: IndexUrl,
        headers: {
          'User-Agent': userAgent,
        },
      };
      request(options, (error, response, body) => {
        if (error) {
          if (self.verbose) {
            console.log(`load failed: ${error}`);
          }
          reject(error);
          return;
        }
        const indexFile = `${cacheDir}/index.json`;
        if (fs.existsSync(indexFile)) {
          if (self.checksumFromFile(indexFile) === self.checksumFromContent(body)) {
            console.log('same hash skip update');
            resolve(Bundled.loadEventsFromDir(cacheDir));
            return;
          }
        }
        fs.writeFileSync(`${newCacheDir}/index.json`, body);

        const entries = JSON.parse(body);
        entries.sort((a, b) => a.year - b.year);

        const promises = self.downloadEntries(entries, newCacheDir);
        Promise.all(promises).then((bodys) => {
          let events = [];
          bodys.forEach((bodyOfYear) => {
            try {
              const valuesOfYear = JSON.parse(bodyOfYear);
              const eventsOfYear = valuesOfYear.map((ele) => new Days(ele.name, ele.range, ele.type));
              events = events.concat(eventsOfYear);
            } catch (err) {
              reject(err);
            }
          });
          self.moveToCurrentCacheDir(entries, cacheDir, newCacheDir);
          resolve(events);
        }).catch((err) => {
          reject(err);
        });
      });
    });
  },
  downloadEntries(entries, newCacheDir) {
    const self = this;
    return entries.map((entry) => {
      const url = `${DataEndpoint}/${entry.year}.json`;
      if (self.verbose) {
        console.log(`loading data from ${url}`);
      }
      const p = rq({
        uri: url,
        headers: {
          'User-Agent': userAgent,
        },
      });

      p.then((body) => {
        const filename = `${newCacheDir}/${entry.year}.json`;
        fs.writeFileSync(filename, body);
      });

      return p;
    });
  },
  moveToCurrentCacheDir(entries, cacheDir, newCacheDir) {
    let files = ['index.json'];
    files = files.concat(entries.map((e) => `${e.year}.json`));
    files.forEach((file) => {
      fs.copyFileSync(`${newCacheDir}/${file}`, `${cacheDir}/${file}`);
      fs.unlinkSync(`${newCacheDir}/${file}`);
    });
  },
  checksumFromFile(file) {
    return this.checksumFromContent(fs.readFileSync(file, 'utf8'));
  },
  checksumFromContent(buff) {
    return crypto.createHash('sha256').update(buff).digest('hex');
  },
};

module.exports = Cache;
