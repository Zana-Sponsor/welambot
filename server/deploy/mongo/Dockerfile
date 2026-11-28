# The database: mongo:8.0 (its newest patch, pulled on every deploy and every Monday), with three changes.
# - It starts as the mongodb user, never as root, so gosu (only used to drop root at start) is removed.
# - The MongoDB shell, run every 10 seconds by the health check, writes no log files.
# - The shell's home is a folder of its own instead of the database's folder.
FROM mongo:8.0
RUN rm -f /usr/local/bin/gosu \
 && printf 'mongosh:\n  disableLogging: true\n' >/etc/mongosh.conf \
 && install -d -o mongodb -g mongodb -m 700 /home/mongodb
ENV HOME=/home/mongodb
USER mongodb
