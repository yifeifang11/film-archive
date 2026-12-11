INSERT INTO cameras(id, manufacturer, model) VALUES ('camera','Canon','A'), ('video','Canon','B');
INSERT INTO film_stocks(id, manufacturer, name, iso, format, type) VALUES ('film','Kodak','Gold',200,'35mm','color');
INSERT INTO rolls(id,name,camera_id,film_stock_id) VALUES ('roll','001','camera','film');
INSERT INTO photos(id,roll_id,frame_number,visibility,status,checksum,width,height,small_key,medium_key,large_key,published_at,roll_thumbnail)
VALUES ('p','roll','01','public','published','a',800,600,'s','m','l',CURRENT_TIMESTAMP,1),
       ('q','roll','X','private','published','b',800,600,'qs','qm','ql',CURRENT_TIMESTAMP,0),
       ('r','roll',NULL,'public','draft','c',800,600,'rs','rm','rl',NULL,0);
INSERT INTO people VALUES ('person','Test Person','test person');
INSERT INTO photo_people VALUES ('p','person');
INSERT INTO photo_colors(photo_id,hex,proportion,rank,lab_l,lab_a,lab_b) VALUES ('p','#ffffff',1,0,1,0,0);
