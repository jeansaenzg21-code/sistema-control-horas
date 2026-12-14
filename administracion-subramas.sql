-- Ejecutar una vez. No modifica usuarios ni actividades históricas.
CREATE TABLE IF NOT EXISTS administracion_usuario_subramas (
  usuario_id INT NOT NULL,
  subrama VARCHAR(60) NOT NULL,
  PRIMARY KEY (usuario_id, subrama),
  CONSTRAINT fk_administracion_subramas_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
);
